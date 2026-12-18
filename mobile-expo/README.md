# ApplyEmail — mobile

The React Native (Expo) app for **ApplyEmail**: research companies, find the right
person, write a personal cold email, and follow up once — from your phone.

The app talks to the same Express API as the web app, so accounts, resumes,
companies, campaigns, sent history, Gmail connections and billing stay in sync.

---

## What's in the app

| Tab | What it does |
| --- | --- |
| **Research** | Upload/refresh a resume, edit the prompt and filters, pick a model, run a search, and open past searches with evidence links. |
| **Companies** | Every company saved from research, searchable and filterable by status; people search across your contacts. Open a company to find people, verify emails/phones, and write an email per person. |
| **Quick Send** | Paste a hiring post or LinkedIn update → the API extracts the email, company, phone and details → verify the company with live evidence → edit or attach a resume → chat on WhatsApp or send. Addresses and phone numbers only ever come from the pasted text. |
| **Outreach** | Campaigns (per-recipient drafts, resume attachment, one automatic follow-up) and a searchable log of everything sent. |
| **You** | Display name, Gmail connect/disconnect, resume profile, plan and billing, ContactOut key, assistant, sign out, delete account. |

Detail screens: company, search run, campaign, campaign creation, resume editor,
billing, assistant chat, and the Gmail OAuth return screen.

Every list has loading skeletons, empty states and retryable error states. All
mutations show a toast on success or failure, and premium-only actions explain
what Full Access unlocks instead of failing silently.

### Email rules baked into the product

- Outreach emails are plain text — no logo, colours, buttons or footer. Your
  signature (name, current role, email, phone, GitHub, LinkedIn, portfolio — once
  each) is added by the server at send time.
- Follow-ups are one automatic email with different wording, 2–3 sentences, no
  links or attachments, sent exactly once.
- Company facts in drafts are grounded in search evidence; the app never invents
  a website, email address or funding round.

---

## Stack

- **Expo SDK 58** (React Native 0.88, React 19) with the React Compiler enabled
- **Expo Router** file-based navigation, typed manually with `useLocalSearchParams`
- **TanStack Query** for server state, caching and background refresh
- **expo-secure-store** for the signed session cookie on device
- **expo-document-picker** + **expo-file-system** for resume uploads
- **expo-web-browser** for Gmail OAuth and browser hand-off
- A small in-house UI kit (`src/components/ui`) — no UI library, so the palette
  and typography stay consistent with the web app: sage `#A4B885`, ink and
  cream white, orange `#F4976C`, gold `#FBE8A6`.

---

## Requirements

- Node.js 20+ and npm
- The ApplyEmail API running (see the repository root README) with PostgreSQL and
  Redis reachable
- For device builds: Xcode 16+ (iOS) or Android Studio (Android), or an Expo
  account for EAS cloud builds

---

## Quick start

```bash
cd mobile-expo
npm install
cp .env.example .env      # then edit the two URLs
npx expo start
```

Press `i` for the iOS simulator, `a` for an Android emulator, or scan the QR code
with a development build. Expo Go works for everything except builds that add
native modules later.

### Environment

| Variable | Purpose | Example |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | API origin, no trailing slash, no `/api/v1` | `http://10.0.2.2:4000` |
| `EXPO_PUBLIC_WEB_URL` | Web app origin for checkout/marketing links | `https://applyemail.com` |

How to reach a local API:

| Client | URL |
| --- | --- |
| iOS simulator | `http://localhost:4000` |
| Android emulator | `http://10.0.2.2:4000` |
| Physical phone (same Wi-Fi) | `http://<your-computer-LAN-IP>:4000` |
| Production | `https://api.your-domain.com` (HTTPS only) |

If a variable is missing the app falls back to `localhost:4000` (iOS) or
`10.0.2.2:4000` (Android). Restart Metro after changing `.env`.

---

## Authentication

Sign-in is email one-time code only, matching the web app's passwordless flow.

1. `POST /auth/email/code` with `{ intent: "login" | "signup", email, name? }`
   sends a six-digit code.
2. `POST /auth/email/verify` with `{ email, code }` and header
   `X-Client-Platform: mobile` returns the user **and** a signed
   `applyemail.sid` value in `sessionCookie` (native fetch cannot read
   `Set-Cookie`).
3. The app stores that value in SecureStore and replays it as a `Cookie` header
   on every request. `401` responses clear the session and return to sign-in.

Sessions last seven days and are stored server-side (`user_sessions`), so signing
out or deleting the account invalidates them immediately. On web builds the app
falls back to the browser's own cookie.

---

## Quick Send and WhatsApp

1. Paste the full post or thread. The API extracts any email address and phone
   number deterministically from that text (never invented), pulls out the
   person, company and role, and verifies the company against live search
   evidence.
2. Review or edit the details, attach/choose a resume, then generate the draft.
   Quick Send emails are written as short, human, post-specific replies — one
   concrete hook from the post, one or two matching resume proofs, one ask,
   plain text with no template sections. When the pasted text reads as a hiring
   post / job advert (role, stack, responsibilities, how to apply), the reply
   uses the clean structured job-post format: a short opening naming the role
   and company with one concrete resume proof, a `Why I fit:` section with 3–4
   one-line resume-backed bullets mapped to the post's requirements, a
   `Relevant stack:` line only when at least three technologies appear in both
   the post and the resume, one low-pressure next step, and the exact signature
   block — plain text, no emojis or markdown.
3. If the post contains a phone number, both the review and compose steps show
   **Chat on WhatsApp**. Tapping it opens a `https://wa.me/<digits>` universal
   link: WhatsApp Web on desktop browsers and the WhatsApp app on a phone
   (installed app via deep link). No WhatsApp account is connected to
   ApplyEmail.
4. A bare 10-digit Indian number (starting 6–9) is normalized to `+91` with a
   visible warning. Ambiguous numbers without a country code hide the button
   until a country code is added, instead of guessing.

---

## Gmail connection on mobile

Sending happens through the user's own Gmail account.

1. In **You → Sending**, tap *Connect Gmail*. The app asks the API for an OAuth
   URL (`GET /integrations/gmail/auth?…` viewed in the system browser).
2. The API stores the pending user in Redis under an OAuth state prefixed `m.`
   and redirects back to `applyemail://gmail-connected?status=success` (or
   `status=error&reason=…`).
3. `expo-web-browser` returns to the app on that scheme; the `gmail-connected`
   screen refreshes the email account query and returns to Settings.

Deep-link setup:

- `app.json` already declares `"scheme": "applyemail"`, so Expo generates the
  `applyemail://` URL type (iOS) and intent filter (Android) automatically.
- The Google Cloud OAuth client must list the **API** callback
  (`https://api.your-domain.com/api/v1/integrations/gmail/callback`), not the app
  scheme. The API then hands control back to the app.
- Quick check on a device:
  - iOS simulator: `xcrun simctl openurl booted "applyemail://gmail-connected?status=success"`
  - Android: `adb shell am start -a android.intent.action.VIEW -d "applyemail://gmail-connected?status=success"`

---

## Scripts

```bash
npm start            # Metro + dev launcher
npm run ios          # start and open the iOS simulator
npm run android      # start and open the Android emulator
npm run web          # run the app in a browser (handy for quick QA)
npm run lint         # eslint (0 errors expected)
npx tsc --noEmit     # type check
npx expo-doctor      # dependency/config health check
```

---

## Project structure

```
mobile-expo/
├─ src/
│  ├─ app/                      # Expo Router routes
│  │  ├─ (auth)/sign-in.tsx     # email OTP sign-in / sign-up
│  │  └─ (app)/                 # authenticated stack
│  │     ├─ (tabs)/             # Research, Companies, Quick Send, Outreach, You
│  │     ├─ company/[id].tsx    # company, people, per-person email composer
│  │     ├─ runs/[id].tsx       # one research run with evidence
│  │     ├─ campaigns/…         # create + review campaigns
│  │     ├─ resume.tsx          # resume profile editor
│  │     ├─ billing.tsx         # plan and checkout hand-off
│  │     ├─ assistant.tsx       # in-app help chat
│  │     └─ gmail-connected.tsx # OAuth return screen
│  ├─ api/                      # fetch client, endpoint map, types, query keys
│  ├─ components/               # email composer, cards, notices, UI kit
│  ├─ providers/                # auth + toast context
│  ├─ lib/                      # formatting, WhatsApp links, document picker helper
│  └─ theme.ts                  # palette, spacing, radii, shadows
├─ assets/images/               # app icon, adaptive icons, splash, favicon
├─ app.json                     # name, scheme, icons, plugins
└─ eas.json                     # development / preview / production profiles
```

---

## Building and publishing

### 1. Link the project to EAS

```bash
npx eas-cli@latest login
npx eas-cli@latest init          # creates the project and fills extra.eas.projectId
```

`app.json` ships with `extra.eas.projectId` set to a placeholder — `eas init`
replaces it. Set your own identifiers first if `com.applyemail.app` is taken:

- iOS `ios.bundleIdentifier`
- Android `android.package`

### 2. Development build (needed for native QA)

```bash
npx eas-cli@latest build --profile development --platform ios
npx eas-cli@latest build --profile development --platform android
```

### 3. Production builds

```bash
npx eas-cli@latest build --profile production --platform all
```

`production` uses `autoIncrement` (remote version source), builds an AAB for
Android and an App Store archive for iOS.

### 4. Submit

```bash
npx eas-cli@latest submit --profile production --platform ios
npx eas-cli@latest submit --profile production --platform android
```

### 5. Over-the-air updates (optional)

```bash
npx eas-cli@latest update --branch production --message "Copy tweaks"
```

### Store checklist

- [ ] Replace `extra.eas.projectId` (via `eas init`) and confirm bundle ID /
      package name.
- [ ] App icon (1024×1024, no transparency), adaptive icon layers and splash are
      already in `assets/images` — regenerate them if you rebrand.
- [ ] Set `expo.version` and let EAS manage build numbers.
- [ ] Write the store listing: name **ApplyEmail**, subtitle
      *Cold emails that sound like you*, category Business/Productivity.
- [ ] Prepare screenshots (6.7" and 6.5" iPhone, 1080×1920 Android) from the
      Research, Company, and Quick Send screens.
- [ ] Privacy: the app processes name, email, resume contents, company notes and
      (if connected) Gmail send access. Publish a privacy policy and App Store
      privacy labels before review; use HTTPS for the production API.
- [ ] Review notes: reviewers need a working inbox to receive the sign-in code.
      Provide a demo account or a test code path for review.
- [ ] Account deletion is available in **You → Delete account** (required by both
      stores).

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| “Can't reach the ApplyEmail server.” | Check `EXPO_PUBLIC_API_URL`, that the API is running, and that a phone is on the same network. Restart Metro after editing `.env`. |
| Android emulator cannot connect | Use `10.0.2.2`, not `localhost`. |
| Network error on a real device | Android blocks plain HTTP in release builds — use HTTPS or a development build. |
| Signed out immediately | The session cookie expired or was revoked; sign in again. Clearing SecureStore via reinstall also signs out. |
| Gmail connect opens but returns nothing | The OAuth client must allow the exact API callback URL, and the app must be opened via the `applyemail://` scheme. |
| Premium actions are locked | Drafting, sending, contact lookups and campaigns need Full Access; the UI links to **You → Plan**. |

---

## Notes

- The mobile app has no offline cache of company data by design; queries refetch
  on focus and pull-to-refresh. Expect 1–4 s API responses on a remote database.
- Outreach text is intentionally plain. Do not add a logo, footer or tracking
  pixel to the email templates.
- This folder is a normal Expo app: `ios/` and `android/` are generated by
  prebuild/EAS and should not be edited by hand.
