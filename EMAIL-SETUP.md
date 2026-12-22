# Mage account email setup

Both apps use the same Supabase Auth project. A player and a Storyteller can use the same login across the two apps. All characters and campaigns stay tied to the existing user ID. Changing the email or password keeps that ID. No SQL migration is needed for email recovery.

## Project owner

1. Open [Supabase](https://supabase.com/dashboard) and choose the project shared by the two builds. Under Authentication, open Sign In / Providers and enable Email and **Confirm email**. Keep secure email change enabled. The apps pause new signups and email changes if confirmation is disabled or cannot be verified. Existing accounts can still sign in and request recovery.
2. Check [SMTP settings](https://supabase.com/docs/guides/auth/auth-smtp). Configure a verified sender and a production SMTP provider for people outside the Supabase project team. Keep all SMTP credentials in Supabase.
3. In Authentication → Emails → Templates, edit **Reset password**. Include the one-time code below in the email body. The mobile app needs the code because an emailed link can open a different browser. If another website uses this project, preserve its existing reset link and label the code as the alternative for Mage.
4. In **Confirm signup**, include the confirmation code below. You may retain the confirmation link. Keep working links in the email change template, and configure Site URL to point to a page your users can reach. Email changes can require confirmation from both addresses.
5. Use a consenting test inbox to check registration, confirmation, sign-in, recovery on a different device and login with the new password. Verify that the old password fails, the user ID stays the same, saved sheets and memberships reappear, and a used code cannot be reused. Check inbox delivery before releasing either build.

### Reset password

```html
<h3>Reset your Mage password</h3>
<p>Enter this one-time code in the Mage app on the password reset screen.</p>
<p><strong>{{ .Token }}</strong></p>
<p>If you did not request this change, ignore this email. Never share the code.</p>
```

### Confirm signup

```html
<h3>Confirm your Mage email</h3>
<p>Enter this one-time code on the Mage confirmation screen.</p>
<p><strong>{{ .Token }}</strong></p>
<p>If you did not create this account, ignore this email.</p>
```

## Players and Storytellers

- Use **Settings → DM Sync** in the player app or the sign-in screen in the DM app. Choose **Forgot password?**, enter the registered email and press **Send reset code**. Use the latest code in the same app, enter the new password twice and sign in again.
- To fix an old address while signed in, use **Change sign-in and recovery email**. Confirm the requested links before signing out. An existing account that was automatically confirmed in the past may still have an unreachable address.
- Without access to the original inbox, contact the project owner for verified account recovery. Creating another account gives it a different ID. Preserve local exports and do not reset app data. Never send passwords or email codes to the organiser.

[Email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords)
