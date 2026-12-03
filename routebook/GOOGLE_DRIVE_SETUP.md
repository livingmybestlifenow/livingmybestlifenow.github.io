# Google Drive backup setup

TripLog Beta hides the Drive section until `GOOGLE_CLIENT_ID` in `routebook/google-config.js` is a real OAuth client id. Nothing is uploaded before a tester taps the button. The backup is encrypted on the phone first.

Joe, do these steps in Google Cloud:

1. Create a Google Cloud project for TripLog Beta.
2. Enable the Google Drive API for that project.
3. Configure the OAuth consent screen. The only scope the app requests is `https://www.googleapis.com/auth/drive.appdata` (the private appDataFolder). Add the tester Google accounts while the app is in testing.
4. Create an OAuth client of type Web application. Set the authorized JavaScript origin to `https://livingmybestlifenow.github.io`. Do not add a client secret to the site.
5. Paste that client id into `GOOGLE_CLIENT_ID` in `routebook/google-config.js` and ship the update.

There is no server and no Apple account. iPhone testers can instead use Save to iCloud Drive, which sends an encrypted file through the share sheet.
