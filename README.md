# Wild Frontier Medical Department Website

Public, static website for the Wild Frontier Medical Department (1907 edition). The design uses forest green, parchment and antique gold with an Edwardian institutional style.

## Pages

- `index.html` — department homepage
- `roster.html` — public staff register, loaded from `data/roster.json`
- `handbook.html` — public summary of department procedures
- `academy.html` — rank progression, training modules and assessment thresholds
- `library.html` — medical reference index
- `recruitment.html` — recruitment information

## Deploy with GitHub Pages

1. Open this repository's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` deploys the site from the `main` branch. Later commits to `main` trigger another deployment.
4. Check the **Actions** tab for the deployment result and the published site URL.

The expected address for the current repository name is:
`https://alexcalder93-web.github.io/redm-medical-roster-bot/`

You may rename the repository to `wfmd-website` in **Settings → General** for a cleaner web address. The Pages URL will then follow the new repository name.

## Updating the public roster

Edit `data/roster.json` and commit the change to `main`. Use only approved public character names and in-character duty statuses.

## Important limitations and safety

- GitHub Pages is static hosting. It does not provide a secure admin login or an in-browser form that can write changes to the roster. Roster updates are made by editing the JSON file in GitHub.
- This is a public website and repository. Do not publish patient records, prescriptions, private contact details, disciplinary information, passwords or confidential staff records.
- Only Alex Mactavish is prefilled as Chief Doctor. Other positions are shown as vacant; confirm appointments and public duty statuses before publishing.
- The handbook is a public summary, not a replacement for the approved full SOP. Verify Murphy's Doctor commands and keybinds against the live server configuration before publishing them as authoritative.
- All treatment and medication references are fictional game-system guidance for roleplay only, not real-world medical advice.
