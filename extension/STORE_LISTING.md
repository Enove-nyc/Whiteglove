# White Glove Itineraries — Chrome Web Store listing

## Short description

Save the page you are viewing into one of your White Glove Itineraries trips.

## Long description

White Glove Itineraries lets you save a booking page into a trip you already have.

Click the toolbar button, then choose the trip and the day. The extension opens the Save to trip page on whitegloveitineraries.com with the current page address and title. If you are signed out, you sign in and return to that page. Sample trips stay read-only.

The extension reads the current tab's address and title only when you open it. It does not read pages in the background, and it does not inject scripts into other sites.

Selected text is not collected by the extension. Reading a selection would need the scripting permission, so the extension skips selected text and stays on activeTab only. The free Save to trip bookmark can include selected text when you use it.

## Category

Travel

## Single-purpose statement

This extension has one purpose: to send the current page's address and title to the user's Save to trip page so they can add that booking to a trip.

## Permission justification

activeTab: used only when the user clicks the toolbar button, so the popup can read the active tab's URL and title and pass them to the Save to trip page. No host permissions and no content scripts are requested.

## Data-use disclosures

- Website content: the current page URL and title, only when the user clicks the extension.
- The data is stored in the trip the user chooses, on their White Glove Itineraries account.
- Nothing is read in the background.
- The data is not sold, and it is not shared with third parties.
- The extension does not collect selected text.

## Rebuilding the package and screenshots

The icon files, the store zip, and the store screenshots are generated locally and are not stored in git.

- `npm run build:extension` runs `extension/build.mjs`. It writes `extension/icons/icon16.png`, `icon32.png`, `icon48.png`, and `icon128.png` from `public/icon-512.png`, then writes `extension/dist-zip/white-glove-itineraries-<version>.zip`.
- `node extension/store-screenshots.mjs` writes `extension/store-screenshots/popup.png` at 1280x800 from the popup and the site icon.
- `extension/store-screenshots/save-page.png` is a local capture of the signed-in Save to trip page. Run `SAVE_PAGE_URL=<signed-in /save URL> node extension/store-screenshots.mjs` on a machine with Chrome. It needs a signed-in session, so it is produced locally.
