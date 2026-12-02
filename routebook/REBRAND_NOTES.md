# TripLog Beta rebrand notes

The public beta name is **TripLog Beta**. The real brand is kept off every screen, title, and file a person can see. Saved data was not migrated.

Restore the original branding by checking out the tag and redeploying that tree:

```
git checkout brand-milezjot
```

That tag points at main commit `b8668f7efbf4d6e6215d187ca9ab7093e6a554fe`, the commit before this change. The tag is on the remote.

These were not changed: IndexedDB name `routebook`, the `/routebook/` path, manifest `id` / `start_url` / `scope`, and storage keys (`routebook-theme`, `routebook-journal`, prefs keys, the `routebook-backup` file kind).

## Strings

| File | Old | New |
| --- | --- | --- |
| `routebook/index.html` `<title>` | MilEZJot | TripLog Beta |
| `routebook/index.html` meta description and `og:description` | MilEZJot. Mileage made easy. … | TripLog Beta. Mileage made easy. … |
| `routebook/index.html` `og:title` | MilEZJot | TripLog Beta |
| `routebook/index.html` `apple-mobile-web-app-title` | MilEZJot | TripLog |
| `routebook/index.html` noscript | MilEZJot needs JavaScript. … | TripLog Beta needs JavaScript. … |
| `routebook/200.html` | same four strings as `index.html` | same new strings |
| `routebook/manifest.webmanifest` `name` | MilEZJot | TripLog Beta |
| `routebook/manifest.webmanifest` `short_name` | MilEZJot | TripLog |
| `routebook/assets/index-wkPW9_Pu.js` home wordmark and `aria-label` | Mil + EZ + Jot | TripLog Beta |
| `routebook/assets/index-wkPW9_Pu.js` sidebar wordmark and `aria-label` | Mil + EZ + Jot | TripLog Beta |
| `routebook/assets/index-wkPW9_Pu.js` install card, prompts, and buttons | Install / Add MilEZJot … | Install / Add TripLog Beta … |
| `routebook/assets/index-wkPW9_Pu.js` trip start copy | MilEZJot will calculate the miles. | TripLog Beta will calculate the miles. |
| `routebook/assets/index-wkPW9_Pu.js` CSV import help | Bring in a MilEZJot or GloveJot mileage file … | Bring in a mileage file saved from this phone. Older exports still work. … |
| `routebook/assets/index-wkPW9_Pu.js` backup and CSV errors | That file is not a MilEZJot backup. | That file is not a TripLog Beta backup. |
| `routebook/assets/index-wkPW9_Pu.js` vehicle limit | MilEZJot keeps up to 6 vehicles. | TripLog Beta keeps up to 6 vehicles. |
| `routebook/assets/index-wkPW9_Pu.js` missing-store error | MilEZJot store is missing. | TripLog Beta store is missing. |
| `routebook/assets/index-wkPW9_Pu.js` crash screen | MilEZJot hit a problem | TripLog Beta hit a problem |
| `routebook/assets/index-wkPW9_Pu.js` backup JSON `app` field | MilEZJot | TripLog Beta |
| `routebook/assets/index-wkPW9_Pu.js` CSV filename prefix | `milezjot-` | `triplog-` |
| `routebook/assets/index-wkPW9_Pu.js` backup filename prefix | `milezjot-backup-` | `triplog-backup-` |
| `routebook/capture-policy.js` backup error | That file is not a MilEZJot backup. | That file is not a TripLog Beta backup. |
| `routebook/capture-policy.js` CSV error | That file is not a MilEZJot mileage CSV. | That file is not a TripLog Beta mileage CSV. |
| `routebook/capture-policy.js` vehicle limit | MilEZJot keeps up to 6 vehicles. | TripLog Beta keeps up to 6 vehicles. |
| `routebook/capture-policy.js` file comment | On-device photo and capture policy for MilEZJot. | On-device photo and capture policy. |
| `beta/index.html` brand line | (none) | TripLog Beta |
| `beta/index.html` `<title>`, `og:title`, `twitter:title` | Beta Testers Wanted: New Mileage Tracker | TripLog Beta: Testers Wanted |

The tagline “Mileage made easy.” is unchanged. It does not contain the private name.

Old CSV and backup files still import. The importer matches column names and the `routebook-backup` kind, not the filename or the `app` label.
