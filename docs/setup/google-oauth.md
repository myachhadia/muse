# Turn on Google sign-in

Muse sends people to Supabase Auth, which sends them to Google and back to the app. Do these steps in order. Use your own project values where a placeholder appears. Do not commit those values.

1. Open Google Cloud Console and create or choose a project for Muse.
2. Configure the OAuth consent screen for that project. Add the app name and the support email. External is fine while you are testing with your own Google account.
3. Create an OAuth client ID. Application type: Web application.
4. Under Authorized JavaScript origins, add the app origin, for example `https://<APP_HOST>`. Add `http://127.0.0.1:8765` only if you also test the local rack.
5. Under Authorized redirect URIs, add the Supabase callback, exactly:
   `https://<SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
6. Copy the client ID and client secret. Keep the secret in Google Cloud and in Supabase only. Do not put it in this repo.
7. In the Supabase dashboard, open Authentication, then Providers, then Google.
8. Turn the Google provider on. Paste the client ID and client secret from step 6.
9. Open Authentication, then URL Configuration. Add the app URL to Redirect URLs, for example `https://<APP_HOST>`. Supabase only returns a session to URLs on that list.
10. Save. Reload the Muse app signed out. Continue with Google should leave Muse for Google and come back signed in.

Until step 8 is saved, Muse stays on the sign-in dialog and says Google sign-in isn't turned on yet.

Email sign-in stays in the page but hidden. It shows only when the page is opened with the email fallback flag set. The default screen is the Google button.
