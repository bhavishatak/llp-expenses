# LLP Expense Tracker on Supabase — setup (about 15 minutes)

When it's done, every partner opens one web address on their phone, taps **Create account**,
and adds it to their home screen like an app. Everyone shares the same expenses and bills.
No PC needs to stay on.

You need two free accounts: **Supabase** (stores the data and bill photos) and **Netlify**
(puts the app on the internet).

---

## Part 1 — Supabase (the database)

1. Go to **supabase.com** → **Start your project** and sign up (Google or GitHub login is fine).
2. Click **New project**.
   - Name: `LLP Expenses`
   - Database password: click **Generate a password** and save it somewhere safe.
   - Region: **South Asia (Mumbai)**.
   - Click **Create new project** and wait about 2 minutes.
3. In the left menu open **SQL Editor** → **New query**. Open the file `schema.sql` from this
   folder (Notepad is fine), copy everything, paste it in, and click **Run**.
   You should see "Success. No rows returned".
4. Left menu: **Authentication** → **Sign In / Providers** → **Email**.
   Turn **off** "Confirm email" and click **Save**.
   (Otherwise every new account must click a link in an email first.)
5. Get the two values the app needs:
   - **Project URL**: click **Connect** at the top of the project (or **Project Settings → Data API**).
     It looks like `https://abcdefgh.supabase.co`.
   - **Publishable key**: **Project Settings → API Keys**. Copy the key that starts with
     `sb_publishable_` (if you only see an "anon public" key, use that).
   These two are safe to share with Claude and to put in the app: the database rules from step 3
   make sure only logged-in people can see anything. **Never share the "secret" or "service_role" key.**

## Part 2 — Put your details in the app

Open `config.js` in this folder with Notepad and paste the two values between the quotes:
```
supabaseUrl: "https://abcdefgh.supabase.co",
supabaseKey: "sb_publishable_xxxxxxxx",
```
Save. (Or send them to Claude and it will do this for you.)

## Part 3 — Netlify (the web address)

1. Go to **app.netlify.com/drop**.
2. Drag this whole **supabase-app** folder onto the page.
3. Sign up when it asks (so the site isn't deleted after an hour).
4. You get an address like `https://random-name-123.netlify.app`. Under
   **Site configuration → Change site name** you can make it e.g. `llp-expenses-yourname`.

**Updating later:** in Netlify open your site → **Deploys** → drag the updated folder onto the
"Drag and drop" box.

## Part 4 — Use it

1. Open your Netlify address on your phone → **Create account**.
2. Add it to the home screen:
   - **Android (Chrome):** ⋮ menu → **Add to Home screen** / **Install app**.
   - **iPhone (Safari):** Share button → **Add to Home Screen**.
3. Send the address to your partners; they tap **Create account** too.

---

## Good to know

- **Free plan:** 500 MB database and 1 GB for bills (photos are shrunk automatically, so
  that's thousands of bills). If nobody opens the app for **7 days**, Supabase pauses the
  project: log in to supabase.com and click **Restore project**. Nothing is lost.
- **Anyone with the address can create an account** and see the expenses. Only share it with
  partners. If you want new accounts to need approval later, ask Claude.
- **Backup:** tap **Download a full backup** at the bottom of the app once a month and keep
  the ZIP safe. It has every expense (Excel, CSV and JSON) and every bill file.
- **Forgot password:** another partner can't reset it from the app. In Supabase open
  **Authentication → Users**, find the person, and use **Send password recovery** (or delete
  the user so they can sign up again; their expenses stay).
