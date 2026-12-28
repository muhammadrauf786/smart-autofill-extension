# smart-autofill-extension: Google Forms Survey Filler, Honest Limits

A Chrome extension that fills three specific Google Forms from local JSON records you supply, in manual mode or an Auto-Pilot queue, with a Google Sheets name check intended to prevent duplicate submissions.

Write-up with honest limits: https://muhammadrauf.com/smart-autofill-extension-google-forms/

## Privacy

No survey records are bundled with this repository. Record data files are gitignored. Load only records you own and are authorised to use, and never commit real survey data.

Only the local `data.json` record files are web accessible, and only to Google Forms pages. The service account key file is never committed and is not web accessible. Sheet identifiers in the background worker are placeholders, set your own locally and share your sheets only with your own service account.

## Honest scope

- Credit: per-form submitted tracking in local storage, a read-only Sheets scope, cached access token, normalized question matching with special cases for medium, qualification, gender and age, a male/female option guard, checkbox unchecking, reset confirmation, and host permissions limited to Google Forms, Sheets and OAuth endpoints.
- It is not a general autofiller. Only three hardcoded Google Forms are recognised, by form address or three exact name questions. Any other form returns Unknown and the buttons stay disabled. There is no import, mapping screen or settings page.
- Duplicate prevention fails open. Missing key file, unreachable sheet, API error or message failure all resolve to not submitted, so submission proceeds unchecked while the banner still says it is checking.
- Duplicate matching is name substring in both directions, so a short name inside a longer different name blocks a record, while spelling differences pass. The name is taken from the first field whose label contains name. The sheet name column is assumed to be column B, rows 2 to 10000.
- Each candidate record triggers a fresh sheet read, so long already-submitted runs mean many API calls.
- Matching deletes non-ASCII characters, so Urdu-only titles normalize to empty and bilingual questions match on English only. Substring option matching can select the wrong option. Dropdown, date, email, number, grid and file questions are not handled and are left blank while submission proceeds. Empty and zero values are skipped.
- Manual mode marks a record submitted if no required-question error is visible one second after clicking submit. Auto-Pilot submits without per-record review and marks success from submit-another-response text. Neither confirms the response reached the sheet.
- Tracking lives in browser local storage. Clearing the profile makes every record pending again, and stale identifiers inflate the progress percentage.
- There is no test suite and no package file.

## Installation

```bash
git clone https://github.com/muhammadrauf786/smart-autofill-extension.git
cd smart-autofill-extension
```

Setup before loading: copy each `data.example.json` to `data.json` in the same folder and put your own records there, replace `YOUR_SHEET_ID` in `background.js` with your own sheet IDs, and add your own `service_account.json` locally. Data files, sheet IDs and the key file must never be committed. Then load the folder as an unpacked extension in Chrome, only for authorised administrative use on forms and records you own. Do not run it against forms or records you do not own.

## Testing

Checked 28 December 2026. All three JavaScript files pass a syntax check and the manifest parses as valid JSON. Data files were counted and field names inspected, with no values reproduced. Matching, name extraction and duplicate logic were executed in isolation on invented values. The extension was not loaded, no form was opened, nothing was submitted and no sheet or service account was touched.

## Build order

1. Keep record data and credentials out of the repository. Sheet identifiers in the code are placeholders, set your own locally.
2. Load records from an access-controlled source or an operator-chosen local file, never bundle them.
3. Remove the web accessible JSON declaration and replace the shipped service account key with per-operator sign-in.
4. Make duplicate checking fail closed, match on a stable identifier plus name, and find the name column by header.
5. Add a review step and confirm submission from the response sheet before marking records submitted.
6. Handle or report dropdown, date and grid questions, and surface unmatched questions.
7. Make form definitions configuration and add tests on invented records.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Invented records only, never commit real survey data or credentials.

## License

MIT, see [LICENSE](LICENSE). The existing licence holder line is unchanged.
