# Check whether the app's Supabase settings allow a read from the images table.
# Run this script from the command line. It uses has_images() from saliency_game/storage.py.

from saliency_game.storage import has_images


# Try reading one image name as a small connection check.
# Report whether the query returned a row or the table was empty.
def main():
    print("Supabase connection OK." if has_images() else "Connected. The images table is empty.")


if __name__ == "__main__":
    main()
