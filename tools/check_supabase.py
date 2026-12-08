from saliency_game.storage import get_supabase


def main():
    rows = get_supabase().table("images").select("name").limit(1).execute().data
    print("Supabase connection OK." if rows else "Connected. The images table is empty.")


if __name__ == "__main__":
    main()
