# Phase 8.7.3: Android UI Usability, Navigation Drawer & Landing Screen Spacing Fix Report

**Date:** November 21, 2026  
**Active Repository:** `C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai`  
**Reference Repository (Strictly Read-Only):** `C:\Users\praga\OneDrive\Documents\Minor Project\yatra-booking-agent`  
**Target Platform:** React Native / Expo Go (Android Physical Runtime)  
**Author:** Antigravity AI Assistant  
**Resolution Status:** **`RESOLVED, AUTOMATED TESTS PASSING & AWAITING USER ON-DEVICE CONFIRMATION`**  

---

## 1. Executive Summary

Phase 8.7.3 resolves three usability and layout defects identified during physical Android device testing in Expo Go:
1. **Issue 1 (Message Composer Navigation Bar & Keyboard Clashing):** The bottom message input was partially clipped behind the Android system navigation bar (3-button / gesture bar) and failed to move cleanly above the keyboard during text entry.
2. **Issue 2 (Navigation Drawer Not Opening):** The hamburger button failed to open the collapsible navigation drawer due to view hierarchy clipping within `KeyboardAvoidingView` and internal touch event leakage to the backdrop.
3. **Issue 3 (Landing Screen Logo Spacing):** The Welcome Hero logo sat too close to the top header, creating an awkward visual gap above the devotional prompt.

In strict adherence to project safety rules:
- Backup repository `yatra-booking-agent` remains untouched and read-only.
- The Royal Plum (`#54152D`) + Champagne Taupe (`#A3826C`) visual identity was 100% preserved.
- Zero Git commits, zero pushes, zero Render deployments, and zero APK builds were executed.
- All 50 Android unit and regression tests pass cleanly.
- The Vite web application production build was verified (`built in 4.55s` with 0 errors).
- Physical device verification is properly framed for user on-device confirmation without false simulation claims.

---

## 2. Defect Analysis & Root Causes

### Issue 1 — Message Composer Hidden by Android Navigation Bar
- **Root Cause 1 (Missing Bottom Safe Area Inset):** `MessageComposer.jsx` applied a fixed `paddingVertical: 6` with zero safe-area padding (`insets.bottom`). On modern Android devices with transparent navigation bars or 3-button navigation (48dp height), the composer rendered behind the physical navigation buttons.
- **Root Cause 2 (Missing Android Soft Keyboard Mode):** `android/app.json` omitted `"softwareKeyboardLayoutMode": "resize"`. In Expo SDK 58 edge-to-edge layouts, the activity window failed to resize smoothly when the virtual keyboard opened.
- **Root Cause 3 (Static Padding on Keyboard Open):** Without detecting virtual keyboard state, any static bottom padding added for the system navigation bar would remain as an awkward gap above the open keyboard.

### Issue 2 — Navigation Drawer Does Not Open
- **Root Cause 1 (Parent Layout Clipping & Elevation):** `SidebarDrawer.jsx` was rendered as a sibling `<View style={StyleSheet.absoluteFillObject}>` inside `KeyboardAvoidingView` in `ChatScreen.jsx`. On Android, sibling views with elevation (`MessageComposer` elevation 2, `Header` elevation 1, and chat cards) and `KeyboardAvoidingView` layout clipping prevented the non-elevated drawer container from rendering or receiving touch events.
- **Root Cause 2 (Touch Conflict & Immediate Dismissal):** `backdrop` and `drawerContainer` lacked explicit `zIndex` separation. Touches intended for the drawer were intercepted by the full-screen backdrop's `TouchableOpacity`, causing the drawer to immediately close or fail to respond.
- **Root Cause 3 (Private Animation Value Check):** Line 156 checked `slideAnim._value === -DRAWER_WIDTH`. With `useNativeDriver: true`, Hermes/React Native animates on the UI thread without updating the JS-thread private `_value`, causing state desynchronization.

### Issue 3 — Landing Screen Logo Position
- **Root Cause:** `heroLogoWrapper` in `ChatScreen.jsx` had `marginTop: 0` inside a centered flex scroll container (`justifyContent: 'center'`). Because the suggestions container at the bottom has substantial height, the visual center of mass was pushed upward, placing the logo uncomfortably high near the header.

---

## 3. Surgical Corrections Applied

### 3.1 `android/app.json` (Issue 1)
Configured `"softwareKeyboardLayoutMode": "resize"` under `expo.android` so the Android window viewport naturally resizes above the IME keyboard:
```json
    "android": {
      "package": "com.yatra.ai",
      "versionCode": 1,
      "adaptiveIcon": {
        "foregroundImage": "./assets/android-icon-foreground.png",
        "backgroundColor": "#58111A"
      },
      "permissions": [
        "android.permission.RECORD_AUDIO",
        "android.permission.INTERNET",
        "android.permission.ACCESS_NETWORK_STATE"
      ],
      "softwareKeyboardLayoutMode": "resize"
    }
```

### 3.2 `android/src/components/MessageComposer.jsx` (Issue 1)
1. Integrated `useSafeAreaInsets` from `react-native-safe-area-context` and `Keyboard` event listeners.
2. Implemented dynamic bottom inset padding:
   - When keyboard is **closed**: `paddingBottom = Math.max(insets.bottom, 10)` (comfortably clears both 3-button 48dp and gesture 20dp navigation bars).
   - When keyboard is **open**: `paddingBottom = 6` (snug spacing above the virtual keyboard without extra gaps).
3. Configured `input` with `maxHeight: 120` and `textAlignVertical: 'top'`, while anchoring the send button to the bottom right (`alignItems: 'flex-end'`), ensuring long multiline messages remain readable and sendable.

### 3.3 `android/src/components/SidebarDrawer.jsx` (Issue 2)
1. Converted the drawer overlay into a top-level native React Native `<Modal>` (`transparent`, `statusBarTranslucent`, `onRequestClose={onClose}`).
2. Introduced clean `isRendered` state to handle entrance and exit animations without relying on private `_value` properties.
3. Isolated touch event hierarchy with explicit z-indices:
   - `modalOverlay`: `zIndex: 9999`
   - `backdrop`: `zIndex: 1`
   - `drawerContainer`: `zIndex: 10`, `elevation: 16`
4. Preserved all drawer functionality: New Chat, conversation search, saved conversation resumption, and secondary navigation links.

### 3.4 `android/src/components/Header.jsx` (Issue 2)
Added `hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}` and `accessibilityRole="button"` to `navButton` (hamburger menu) to provide an expansive, responsive touch target on all phone displays.

### 3.5 `android/src/screens/ChatScreen.jsx` (Issue 3)
1. Added `marginTop: 18` to `styles.heroLogoWrapper`, shifting the circular logo slightly downward into a natural focal position.
2. Balanced `welcomeContentContainer` padding (`paddingTop: 16`, `paddingBottom: 24`).
3. Preserved `YatraLogo` size (48dp), devotional greeting badge (`🙏 JAI MATA DI`), and typography.

---

## 4. Summary of Files Changed

| File | Type | Changes |
| :--- | :--- | :--- |
| `android/app.json` | Config | Added `softwareKeyboardLayoutMode: "resize"` to `expo.android`. |
| `android/src/components/MessageComposer.jsx` | Component | Added safe-area insets, keyboard listener, dynamic padding, and 120dp multiline expansion. |
| `android/src/components/SidebarDrawer.jsx` | Component | Implemented `<Modal>` wrapper, `isRendered` lifecycle, z-index hierarchy, and touch isolation. |
| `android/src/components/Header.jsx` | Component | Added generous `hitSlop` and accessibility role to hamburger menu button. |
| `android/src/screens/ChatScreen.jsx` | Screen | Adjusted `heroLogoWrapper` `marginTop: 18` and `welcomeContentContainer` vertical padding. |
| `android/package.json` | Config | Added `phase8_7_3_usability_fixes.test.mjs` to `npm test`. |
| `android/src/__tests__/phase8_7_3_usability_fixes.test.mjs` | Test | Added 8 focused regression tests for all three fixes. |

---

## 5. Verification & Test Results

### 5.1 AST Undeclared Identifier Audit
```powershell
node android/src/__tests__/test_ast_check.mjs
```
**Result:** **`PASS (0 undeclared variables across all 30 source files)`**

### 5.2 Focused Regression Test Suite (`phase8_7_3_usability_fixes.test.mjs`)
- `✔ Issue 1: Message Composer Safe-Area and Navigation Insets` (PASS)
- `✔ Issue 1: Multiline Input Expansion and Send Button Visibility` (PASS)
- `✔ Issue 1: Expo App Configuration SoftwareKeyboardLayoutMode` (PASS)
- `✔ Issue 2: Navigation Drawer Top-Level Modal Rendering` (PASS)
- `✔ Issue 2: Overlay Stacking, zIndex, Elevation and Event Isolation` (PASS)
- `✔ Issue 2: Hamburger Button Touch Target & Header Integration` (PASS)
- `✔ Issue 2: Preservation of All Drawer Links and Actions` (PASS)
- `✔ Issue 3: Landing Screen Logo Position and Spacing` (PASS)

### 5.3 Complete Android Test Suite (`npm test`)
```powershell
npm test
```
- `api_service.test.mjs`: 20/20 PASS
- `auth_contract.test.mjs`: 7/7 PASS
- `ui_redesign_drawer.test.mjs`: 6/6 PASS
- `phase8_5_android_acceptance.test.mjs`: 9/9 PASS
- `phase8_7_3_usability_fixes.test.mjs`: 8/8 PASS
- **Total:** **50 / 50 PASS (0 failures, 415ms)**

### 5.4 Metro Clean Bundler Export
```powershell
npx expo export -p android -c --no-bytecode
```
**Output:**
```text
Android Bundled 30673ms index.js (1008 modules)
› android bundles (1): _expo/static/js/android/index-f2f316db56bac2af5108c5fa9d67ef3b.js (1.6MB)
```
**Result:** **`PASS (1008 modules compiled with 0 errors)`**

### 5.5 Vite Web Application Build
```powershell
npm run build
```
**Output:** `✓ built in 4.55s` (`dist/index.html` 0.94 kB, `dist/assets/index-CYMMqrnS.css` 14.19 kB, `dist/assets/index-BfhGiSTK.js` 697.4 kB).  
**Result:** **`PASS (Zero web regressions)`**

---

## 6. Physical-Device Verification Checklist (For User On-Device Confirmation)

Please restart Expo Go with a cleared cache:
```powershell
cd "C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\android"
npx expo start -c
```
*(Add `--tunnel` if testing on mobile data or separate Wi-Fi networks).*

Execute the following 6 checks on your phone:
1. [ ] **Resting Message Composer:** Verify the message input sits comfortably above the Android system navigation buttons / gesture bar when not typing.
2. [ ] **Keyboard Interaction:** Tap the input; verify the composer rises above the keyboard without being clipped and without leaving an excessive bottom gap.
3. [ ] **Multiline Input:** Type a 3-line query; verify the text input expands upward, text is visible, and the send button remains accessible.
4. [ ] **Navigation Drawer Opening:** Tap the hamburger icon in the top-left; verify the drawer smoothly slides open over the chat screen.
5. [ ] **Backdrop Tap to Dismiss:** Tap anywhere on the dark backdrop outside the drawer; verify the drawer smoothly slides closed.
6. [ ] **Landing Logo Position:** Confirm the circular Yatra AI logo on the Welcome screen sits in a balanced, natural position without excessive top spacing.

---

## 7. Safety Compliance Confirmation
- **Active Repository Only:** Modifications strictly confined to `yatra-ai/android/`.
- **Backup Repository:** `yatra-booking-agent` remains untouched and read-only.
- **Git State:** Preserved with zero commits, zero pushes, zero Render deployments, and zero APK builds.

