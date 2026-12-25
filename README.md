# WFMD GitHub Pages Website

Responsive static website for the Wild Frontier Medical Department, styled as an Edwardian institution in forest green, parchment and antique gold.

## Pages
- `index.html` — Home
- `roster.html` — Staff Roster
- `handbook.html` — Department Handbook
- `academy.html` — Medical Training Academy
- `library.html` — Medical Library
- `recruitment.html` — Recruitment

## Publish for free with GitHub Pages
1. Sign in to GitHub and create a **public** repository, e.g. `wfmd-website`.
2. Upload the contents of this folder to the repository root (not the ZIP file).
3. Open **Settings → Pages**.
4. Under Build and deployment, select **Deploy from a branch**.
5. Select branch `main` and folder `/ (root)`, then Save.
6. Wait for deployment. GitHub displays the public website address in Settings → Pages.

## Update the public roster
Edit `data/roster.json` and commit the change. Example:
```json
[
  {"rank":"Chief Doctor","name":"Alex Mactavish","status":"On Duty"},
  {"rank":"Doctor","name":"Example Character","status":"Off Duty"}
]
```
The roster page loads this file automatically. Use only approved public character names and duty statuses.

## Important limitations and safety
- GitHub Pages is static hosting. It does not provide a secure admin login or a form that writes changes to the roster. Roster updates require editing `data/roster.json` in GitHub.
- The site and repository are public. Do not publish patient records, prescriptions, private contact details, disciplinary information, passwords or confidential staff records.
- Only Alex Mactavish is prefilled; other ranks are marked vacant. Confirm all names and statuses before publishing.
- The handbook is a public summary, not a replacement for the approved full SOP. Add the complete approved document before treating this site as the definitive operational manual.
- Verify Murphy's Doctor commands and keybinds against the live server configuration before publishing them as authoritative.
- All treatment and medication references are fictional game-system guidance for roleplay only, not real-world medical advice.
