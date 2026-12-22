"""Load the ImageNet labels shared by the classifier and the About tab."""

import json
from functools import cache
from urllib.request import urlopen

IMAGENET_LABELS_URL = (
    "https://raw.githubusercontent.com/anishathalye/"
    "imagenet-simple-labels/master/imagenet-simple-labels.json"
)


@cache
def get_imagenet_labels():
    """Fetch the labels in model output order and reuse them after the first successful load."""
    with urlopen(IMAGENET_LABELS_URL, timeout=30) as response:
        return json.load(response)
