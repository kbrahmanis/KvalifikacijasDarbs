import requests
import timm
import torch
import torch.nn.functional as F
from torchvision import transforms

from .overlays import create_overlay, resize_heatmap


DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

MODEL_INPUT_SIZE = 224

LABELS_URL = (
    "https://raw.githubusercontent.com/anishathalye/"
    "imagenet-simple-labels/master/imagenet-simple-labels.json"
)

image_transform = transforms.Compose([
    transforms.Resize((MODEL_INPUT_SIZE, MODEL_INPUT_SIZE)),
    transforms.ToTensor(),
    transforms.Normalize(
        mean=[0.485, 0.456, 0.406],
        std=[0.229, 0.224, 0.225]
    ),
])


def load_model():
    
    model = timm.create_model("resnet50", pretrained=True)
    model.eval()
    model.to(DEVICE)

    return model


def load_labels():

    response = requests.get(LABELS_URL, timeout=30)
    response.raise_for_status()

    return response.json()


def register_gradcam_hook(model):

    saved = {}

    def save_activations(module, inputs, output):
        saved["activations"] = output

    target_layer = model.layer4[-1]
    hook = target_layer.register_forward_hook(save_activations)

    return saved, hook


def prepare_image(image):
    return image_transform(image)


def generate_gradcam(model, batch, saved):

    # Run the model
    logits = model(batch)

    probabilities = F.softmax(logits, dim=1)

    # Select the best class for each image
    target_classes = logits.argmax(dim=1)

    batch_indices = torch.arange(
        batch.shape[0],
        device=DEVICE
    )

    selected_logits = logits[batch_indices, target_classes]

    # Calculate gradients
    activations = saved["activations"]

    gradients = torch.autograd.grad(
        outputs=selected_logits.sum(),
        inputs=activations
    )[0]

    # Calculate Grad-CAM weights
    # Average the gradients across spatial dimensions.
    weights = gradients.mean(dim=(2, 3), keepdim=True)

    # Generate heatmaps
    cam = (weights * activations).sum(dim=1)

    # Remove negative contributions.
    cam = F.relu(cam)

    # Resize heatmaps to model input dimensions
    cam = F.interpolate(
        cam.unsqueeze(1),
        size=(MODEL_INPUT_SIZE, MODEL_INPUT_SIZE),
        mode="bilinear",
        align_corners=False
    ).squeeze(1)

    # Normalize each heatmap to [0, 1]
    cam_min = cam.amin(dim=(1, 2), keepdim=True)
    cam_max = cam.amax(dim=(1, 2), keepdim=True)

    cam = (cam - cam_min) / (cam_max - cam_min + 1e-8)

    heatmaps = cam.detach().cpu().numpy()

    return probabilities.detach(), heatmaps


def get_predictions(probabilities, labels):
    top_probs, top_indices = torch.topk(probabilities, 5)

    predictions = []

    for prob, class_idx in zip(top_probs, top_indices):
        predictions.append({
            "category": labels[class_idx.item()],
            "confidence": round(prob.item() * 100, 2)
        })

    return predictions


def analyze_image(image, model, labels):
    original_image = image.convert("RGB")
    batch = prepare_image(original_image).unsqueeze(0).to(DEVICE)
    saved, hook = register_gradcam_hook(model)
    try:
        with torch.enable_grad():
            probabilities, heatmaps = generate_gradcam(model, batch, saved)
    finally:
        hook.remove()

    heatmap = resize_heatmap(heatmaps[0], original_image)
    overlay = create_overlay(original_image, heatmap)
    predictions = get_predictions(probabilities[0], labels)
    return overlay, predictions, heatmaps[0]
