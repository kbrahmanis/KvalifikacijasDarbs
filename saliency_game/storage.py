import os
from functools import lru_cache

from dotenv import load_dotenv
from storage3.exceptions import StorageApiError
from supabase import create_client

from .config import PROJECT_ROOT


load_dotenv(PROJECT_ROOT / ".env")


@lru_cache(maxsize=1)
def get_supabase():
    return create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])


def image_row(column, value, fields):
    rows = get_supabase().table("images").select(fields).eq(column, value).limit(1).execute().data
    if not rows:
        raise FileNotFoundError
    return rows[0]


def download(bucket, object_path):
    try:
        return get_supabase().storage.from_(bucket).download(object_path)
    except StorageApiError as error:
        if str(error.status) == "404":
            raise FileNotFoundError from error
        raise
