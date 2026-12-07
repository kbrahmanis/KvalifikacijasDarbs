from supabase_client import supabase

response = supabase.table("images").select("*").execute()

print(response.data)