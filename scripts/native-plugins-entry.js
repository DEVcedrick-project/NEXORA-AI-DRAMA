export { Clipboard } from "@capacitor/clipboard";
export { PushNotifications } from "@capacitor/push-notifications";
export { LocalNotifications } from "@capacitor/local-notifications";
export { FirebaseAppCheck } from "@capacitor-firebase/app-check";
// Explicitly register the AdMob Capacitor plugin in the native web bundle.
export { AdMob } from "@capacitor-community/admob";
import { registerPlugin } from "@capacitor/core";
export const NexoraUpdater = registerPlugin("NexoraUpdater");
export { App } from "@capacitor/app";
export { Browser } from "@capacitor/browser";
