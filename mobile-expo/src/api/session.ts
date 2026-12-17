import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * Web browsers get the httpOnly session cookie for free. Native fetch cannot
 * read `Set-Cookie`, so the API returns a signed cookie value to the app once,
 * and we replay it on every request. It lives in SecureStore (Keychain /
 * EncryptedSharedPreferences) and is cleared on sign out.
 */
const KEY = "applyemail.session";
const isWeb = Platform.OS === "web";

let cached: string | null | undefined;

function webStore() {
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

export async function getSessionCookie() {
  if (cached !== undefined) return cached;
  try {
    cached = isWeb ? webStore()?.getItem(KEY) ?? null : await SecureStore.getItemAsync(KEY);
  } catch {
    cached = null;
  }
  return cached;
}

export async function setSessionCookie(value: string) {
  cached = value;
  try {
    if (isWeb) webStore()?.setItem(KEY, value);
    else await SecureStore.setItemAsync(KEY, value);
  } catch {
    // The in-memory copy still works for this launch.
  }
}

export async function clearSessionCookie() {
  cached = null;
  try {
    if (isWeb) webStore()?.removeItem(KEY);
    else await SecureStore.deleteItemAsync(KEY);
  } catch {
    // Nothing else to do.
  }
}
