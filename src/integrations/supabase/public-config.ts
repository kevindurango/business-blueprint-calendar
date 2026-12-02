// The calendar's Supabase project. Both values are public by design: the publishable key is sent to
// every visitor's browser and only allows what the database's access rules allow. Keeping them here
// means the site needs no environment variables on Vercel. Never put the secret (sb_secret_...) or
// service-role key in this file.
//
// Environment variables (VITE_SUPABASE_URL / SUPABASE_URL and the matching *_PUBLISHABLE_KEY) still
// win when they are set, so Lovable and local development keep working unchanged.

export const SUPABASE_PUBLIC_URL = "https://vtditipbpnbrjefnsour.supabase.co";
export const SUPABASE_PUBLIC_KEY = "sb_publishable_Qc0BABY_89YhuyYnXYuyuw_CZDsCCk_";
