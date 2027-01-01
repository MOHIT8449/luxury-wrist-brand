"""Opens the debug app on a running emulator and checks the home, login and location screens.

    python3 screens.py app-debug.apk OUT_FOLDER

No real login is used: a signed-in driver is imitated by writing the app's saved settings (debug build only, run-as),
so nothing is sent to the ERP. Each step saves a photo; a missing text or a crash fails the run.
"""
import re, subprocess, sys, time, pathlib

PKG = "com.luxurywristbrand.erp"
APK, OUT = sys.argv[1], pathlib.Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)


def adb(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, text=True, timeout=120, **k).stdout


def tree():
    for _ in range(5):
        adb("shell", "uiautomator", "dump", "/sdcard/w.xml")
        x = adb("shell", "cat", "/sdcard/w.xml")
        if "<node" in x:
            return x
        time.sleep(1)
    return ""


def nodes():
    out = []
    for n in re.findall(r"<node [^>]*>", tree()):
        g = lambda k: (re.search(rf' {k}="([^"]*)"', n) or [0, ""])[1]
        b = list(map(int, re.findall(r"\d+", g("bounds"))))
        out.append((g("text").replace("&amp;", "&"), g("resource-id").split("/")[-1], b))
    return out


def find(want, wait=15):
    end = time.time() + wait
    while True:
        seen = nodes()
        for text, rid, b in seen:
            if want == rid or (want in text):
                return b
        if time.time() > end:
            shot("failed")
            raise SystemExit(f"NOT FOUND: {want!r}\nOn screen: {[t for t, _, _ in seen if t]}")
        time.sleep(1)


def tap(want):
    b = find(want)
    adb("shell", "input", "tap", str((b[0] + b[2]) // 2), str((b[1] + b[3]) // 2))
    time.sleep(1.5)


def shot(name):
    with open(OUT / f"{name}.png", "wb") as f:
        subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=f, timeout=60)


def start():
    adb("shell", "am", "force-stop", PKG)
    print(adb("shell", "am", "start", "-W", "-n", f"{PKG}/.DriverTrackingActivity"))


def settings(**values):
    rows = "".join(
        f'<string name="{k}">{v}</string>' if isinstance(v, str) else f'<boolean name="{k}" value="{str(v).lower()}" />'
        for k, v in values.items())
    adb("shell", "am", "force-stop", PKG)
    subprocess.run(["adb", "shell", f"run-as {PKG} sh -c 'mkdir -p shared_prefs; cat > shared_prefs/driver-gps.xml'"],
                   input=f"<?xml version='1.0' encoding='utf-8'?><map>{rows}</map>", text=True, check=True, timeout=60)


print(adb("install", "-r", APK))
adb("logcat", "-c")

# 0. The LWB logo on the app icon, in the phone's list of apps
adb("shell", "input", "keyevent", "3"); time.sleep(3)
adb("shell", "input", "swipe", "540", "1900", "540", "500", "200"); time.sleep(2)
find("LWB ERP"); shot("0-app-icon")
adb("shell", "input", "keyevent", "3")

# 1. Home first, then login
start()
find("home_sign_in"); find("Privacy Policy"); shot("1-home")
tap("home_sign_in")
find("Welcome Back"); find("agree_box"); shot("2-login")

# Empty form, then no tick: says what is missing
tap("sign_in"); find("Enter your mobile number")
tap("email"); adb("shell", "input", "text", "9999999999")
tap("password"); adb("shell", "input", "text", "notreal"); shot("3-login-keyboard")
adb("shell", "input", "keyevent", "66"); time.sleep(1)  # Done on the keyboard = Agree & Sign In
find("Tick the box"); find("sign_in"); shot("4-login-not-ticked")
tap("Show"); find("notreal")

# Back = home, not out of the app
adb("shell", "input", "keyevent", "4"); time.sleep(1)
if not any(rid == "home_sign_in" for _, rid, _ in nodes()):
    adb("shell", "input", "keyevent", "4")
find("home_sign_in")

# 2. Driver after login: the notice, before any Android permission question
settings(session="x:x", tracked=True, agreed=True)
start()
find("even when the app is closed or not in use", 40); find("notice_agree"); shot("5-allow-location")
b = find("notice_policy")
for _ in range(4):
    adb("shell", "input", "swipe", str(b[0] + 200), str(b[1] + 700), str(b[0] + 200), str(b[1] + 100), "300")
time.sleep(1); shot("6-allow-location-end")
tap("notice_agree"); find("notice_agree", 40)  # not saved on the server (no real login): the notice stays
if "permissioncontroller" in tree():
    raise SystemExit("Permission asked before the notice was saved")

# 3. Notice accepted: Android's own questions, one after the other
settings(session="x:x", tracked=True, agreed=True, noticed=True)
start()
find("While using the app", 40); shot("7-android-location"); tap("While using the app")
find("notifications"); shot("8-android-notifications"); tap("permission_allow_button")
find("Allow all the time"); shot("9-all-the-time")

# 4. Small phone and large letters: the button stays reachable
adb("shell", "wm", "size", "720x1280"); adb("shell", "wm", "density", "320"); adb("shell", "settings", "put", "system", "font_scale", "1.15")
adb("shell", "pm", "clear", PKG)
start(); find("home_sign_in"); shot("10-home-small-phone"); tap("home_sign_in"); find("sign_in"); shot("11-login-small-phone")
settings(session="x:x", tracked=True, agreed=True)
start(); find("notice_agree", 40); shot("12-allow-small-phone")

# 5. Everything allowed, but the phone's location is off: the ERP stays closed on every way in. No internet, so nothing is sent.
def link():
    adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "https://luxurywristbrand.com/order.html", "-p", PKG)


def icon():  # what the phone's home screen sends
    adb("shell", "am", "start", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "-f", "0x10200000",
        "-n", f"{PKG}/.DriverTrackingActivity")


def location(on):
    adb("shell", "cmd", "location", "set-location-enabled", "true" if on else "false")


def erp_opened(what):
    for _ in range(30):
        top = re.search(r"topResumedActivity=.*", adb("shell", "dumpsys", "activity", "activities"))
        if top and "DriverTrackingActivity" not in top[0] and "launcher" not in top[0].lower():
            return print(what, "->", top[0])
        time.sleep(1)
    shot("failed")
    seen = re.findall(r".*(?:ResumedActivity|\* Hist).*", adb("shell", "dumpsys", "activity", "activities"))
    raise SystemExit(f"ERP did not open: {what}\n" + "\n".join(seen[:15]))


# Chrome without its first-run questions, as on a phone in use
adb("shell", "echo 'chrome --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line")
adb("shell", "am", "set-debug-app", "--persistent", "com.android.chrome")
adb("shell", "wm", "size", "reset"); adb("shell", "wm", "density", "reset"); adb("shell", "settings", "put", "system", "font_scale", "1.0")
settings(session="x:x", tracked=True, agreed=True, noticed=True)
for right in ("ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "POST_NOTIFICATIONS"):
    adb("shell", "pm", "grant", PKG, f"android.permission.{right}")
adb("shell", "appops", "set", PKG, "USE_FULL_SCREEN_INTENT", "allow")
adb("shell", "svc", "wifi", "disable"); adb("shell", "svc", "data", "disable")
location(False)
start(); find("Turn on location", 40); shot("13-location-off")
adb("shell", "am", "force-stop", PKG)
link(); find("Turn on location", 40)
location(True)
start(); erp_opened("Location on")
# Urgent task popup (1 Jan 2027): its channel has no sound and two vibrations
for _ in range(20):
    ch = re.search(r"NotificationChannel\{[^\n]*?mId='task-popup'[^\n]*", adb("shell", "dumpsys", "notification"))
    if ch:
        break
    time.sleep(1)
print(ch and ch[0])
if not ch or "mSound=null" not in ch[0] or "250, 150, 250" not in ch[0]:
    raise SystemExit("task-popup channel missing, or it has a sound / other vibration")
location(False); time.sleep(1)
icon(); find("Turn on location", 40); shot("14-location-off-again")
adb("shell", "pm", "clear", PKG); adb("shell", "am", "force-stop", "com.android.chrome"); time.sleep(2); link(); erp_opened("Link, nobody signed in")

# The popup itself: an urgent task, then a rate request (closed by Approve / Reject in the ERP, so no Done).
adb("root"); time.sleep(3); adb("wait-for-device")
def popup(title, details):
    subprocess.run(["adb", "shell", f"am start -n {PKG}/.SirenActivity -f 0x14000000 --el id 42 --es title '{title}' --es details '{details}' --es by 'SAMPLE PERSON (Salesman)' --ei count 2 --ei every 20"], timeout=60)
popup("Send the truck to SAMPLE TRADERS", "Party is waiting since morning.")
find("Done"); find("Later"); find("Open task in ERP"); shot("15-task-popup")
popup("Lower rate asked: SAMPLE TRADERS · LXY-00001", "250 ML ORANGE ₹445, asked ₹442")
find("Approve / Reject"); find("Later"); shot("16-rate-popup")

crash = adb("logcat", "-d", "-b", "crash")
if PKG in crash:
    raise SystemExit("CRASH:\n" + crash[-4000:])
print("All screens OK")
