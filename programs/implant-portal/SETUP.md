# Implant Planning Portal – setup guide

Total time: about 45 minutes, once. Steps 1–6 are clicks in the Firebase console;
steps 7–10 are commands on your computer.

## 1. Create the Firebase project
1. Open https://console.firebase.google.com → **Add project**.
2. Name it, for example `implant-planning`. Note the **project ID** it shows (e.g. `implant-planning-1a2b3`).
3. Turn **off** Google Analytics → **Create project**.

## 2. Turn on billing (Blaze plan)
File storage and notifications need the pay-as-you-go plan. At ~8 cases a week it costs a few dollars a month.
1. Bottom-left **Upgrade** → **Blaze** → choose or add a billing account.
2. Set a budget alert of **$20**.

## 3. Database (Firestore)
1. **Build → Firestore Database → Create database**.
2. Location: **me-west1 (Tel Aviv)**. The notifications code expects this region.
3. Start in **production mode**. The real rules get uploaded in step 8.

## 4. File storage
1. **Build → Storage → Get started** → same location (**me-west1**) → production mode.

## 5. Login methods
1. **Build → Authentication → Get started → Sign-in method**.
2. **Email/Password** → enable, and also enable **Email link (passwordless sign-in)** → Save.
3. **Phone** → enable → Save.
4. **Settings → SMS region policy** → Allow → **Israel**. This limits SMS costs and abuse.

## 6. Register the web app
1. **Project settings (⚙) → General → Your apps → Web (</>)**. Nickname: `portal`. Skip hosting setup here.
2. Copy the values from `firebaseConfig` into a new file named `.env.local` in the project folder. Use `.env.example` as the template.

## 7. Install tools (once per computer)
Requires Node.js 22 or newer (https://nodejs.org).

```
npm install -g firebase-tools
firebase login
```

## 8. Build and deploy
Run these from the project folder. Replace `YOUR-PROJECT-ID` with your project ID.

```
firebase use --add YOUR-PROJECT-ID
npm install
npm run build
firebase deploy --only firestore,storage,hosting
```

The app is now live at `https://YOUR-PROJECT-ID.web.app`.

## 9. Allow the browser to read files (CORS)
Open **Google Cloud Shell** at https://shell.cloud.google.com, signed in with the same Google account.
Replace the project ID in the first line, then paste all of it:

```
PROJECT=YOUR-PROJECT-ID
gcloud config set project $PROJECT
cat > cors.json <<'EOF'
[{"origin":["https://*.web.app","https://*.firebaseapp.com","http://localhost:5173"],"method":["GET","HEAD"],"responseHeader":["Content-Type","Content-Length","Content-Disposition"],"maxAgeSeconds":3600}]
EOF
gcloud storage buckets update gs://$PROJECT.firebasestorage.app --cors-file=cors.json
```

If that bucket name is not found, check its exact name under **Storage** in the Firebase console and use it instead.

## 10. Make yourself the admin
1. Open the app and sign in with your phone or email. You will see "אין לכם עדיין גישה" (no access yet). That is expected.
2. Firebase console → **Authentication → Users** → copy your **User UID**.
3. **Firestore → Start collection** → Collection ID: `admins` → Document ID: *paste your UID* → add a field `name` (string) = `Dudu` → Save.
4. Reload the app. You now see the case inbox and the **מרפאות** (clinics) tab.

## 11. Start the pilot
1. **מרפאות** → add the pilot clinic → **+ קישור הזמנה חדש** with role **מנהל/ת מרפאה**.
2. Send the link (or show the QR code) to the clinic manager. They invite their own staff from the **צוות** tab.

---

## Optional: notifications (Telegram to you, email to clinics)
Without this step the app still works fully. You just won't get alerts.

1. **Telegram:** create a bot with @BotFather and copy its token. Send the bot any message, then get your chat ID from `https://api.telegram.org/bot<TOKEN>/getUpdates`.
2. **Email:** create a free account at https://resend.com and an API key. To send from your own address, verify a domain there. Otherwise keep the default sender.
3. Copy `functions/.env.example` to `functions/.env` and fill it in.
4. Run:

```
firebase functions:secrets:set TELEGRAM_BOT_TOKEN
firebase functions:secrets:set RESEND_API_KEY
firebase deploy --only functions
```

If you don't want one of the two channels, type `none` as that secret's value.

## Optional: run the security tests
These tests prove that one clinic can never see another clinic's cases. They need Java 21 (https://adoptium.net).

```
cd tests
npm install
npm test
```

## Updating the app later
```
npm run build
firebase deploy --only hosting
```

Clinics get the new version automatically within about 30 minutes, or right away when they reopen the app.

## Running locally for development
```
npm run dev
```
Then open http://localhost:5173. Add `localhost` under **Authentication → Settings → Authorized domains** if it isn't there already.
