# Download and number photos from the COCO test image list for offline preparation.
# Run this script from the command line. It uses PROJECT_ROOT from saliency_game/__init__.py.

import json
import zipfile
from io import BytesIO
from urllib.request import urlopen

from PIL import Image

from saliency_game import PROJECT_ROOT

TOTAL_IMAGES = 50
OUTPUT_DIR = PROJECT_ROOT / "photos"
BASE_URL = "http://images.cocodataset.org/test2017/"
METADATA_URL = "http://images.cocodataset.org/annotations/image_info_test2017.zip"


# Download the COCO metadata ZIP and read its list of image filenames.
# Open the JSON inside the ZIP directly in memory.
def get_image_filenames():
    with urlopen(METADATA_URL, timeout=60) as response:
        archive_bytes = response.read()
    with zipfile.ZipFile(BytesIO(archive_bytes)) as archive:
        # Search by the final filename since the JSON may sit inside a folder in the ZIP.
        entry = next(name for name in archive.namelist() if name.endswith("image_info_test2017.json"))
        with archive.open(entry) as file:
            return [image["file_name"] for image in json.load(file)["images"]]


# Download up to 50 valid COCO photos and save them as numbered JPEGs.
# Skip any failed download and use consecutive numbers for the photos saved successfully.
def download_images():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    downloaded = 0
    for filename in get_image_filenames():
        if downloaded == TOTAL_IMAGES:
            break
        url = BASE_URL + filename
        try:
            with urlopen(url, timeout=30) as response:
                data = response.read()
            with Image.open(BytesIO(data)) as photo:
                path = OUTPUT_DIR / f"image_{downloaded + 1}.jpg"
                # Write JPEGs in RGB with a high quality setting to retain image detail.
                photo.convert("RGB").save(path, quality=95)
            downloaded += 1
            print(f"[{downloaded}/{TOTAL_IMAGES}] Saved {path}")
        except OSError as error:
            print(f"Failed: {url} - {error}")
    print(f"\nDownloaded {downloaded} images into '{OUTPUT_DIR}'.")


if __name__ == "__main__":
    download_images()
