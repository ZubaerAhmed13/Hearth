# Hearth for Android

The app shows Hearth from its own address and adds what a browser can't do: calls that ring while it is closed, a notification during calls, sharing from other apps, choosing the speaker, and its own updates. New versions of the website therefore need no new app.

* `app/src/main/java/family/hearth/app/Page.kt` the window with Hearth in it, `Bridge.kt` what the page may ask the phone for
* `Push.kt` and `RingService.kt` notifications and ringing, `CallService.kt` and `Sound.kt` calls
* `release.sh <number> <name> [what is new]` builds the app into `public/app`. It needs the key, which is never stored here.
* The page's side is `src/lib/app.ts`, `src/lib/phone.ts` and `src/ui/Phone.tsx`; `test/app.mjs` tests it.
