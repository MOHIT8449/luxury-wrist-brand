"""Run with Python Playwright and Chromium. All browser requests stay in this fixture."""
import os
import unittest
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
CATALOG = {"brands": [{"id": "a", "name": "Beverages"}],
           "skus": [{"brand": "a", "name": "Apple juice", "category": "Juice", "pcs": 12}]}


class Review(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv("CHROME_PATH"))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.remote, self.errors = [], []
        self.p = self.browser.new_page(viewport={"width": 320, "height": 800},
                                       service_workers="block", reduced_motion="reduce")
        self.p.on("pageerror", lambda e: self.errors.append(str(e)))
        self.p.route("**/*", self.route)
        self.p.set_default_timeout(5000)

    def tearDown(self):
        self.p.close()
        self.assertEqual(self.errors, [])

    def route(self, route):
        url = urlsplit(route.request.url)
        if url.hostname == "localhost":
            path = (ROOT / url.path.lstrip("/")).resolve()
            if ROOT in path.parents and path.is_file():
                return route.fulfill(path=path)
        self.remote.append(url.path)
        if url.path.endswith("/lwb_web_catalog") and self.remote.count(url.path) == 2:
            return route.fulfill(json=CATALOG, headers={"Access-Control-Allow-Origin": "*"})
        route.abort()

    def visit(self, path):
        self.p.goto("http://localhost/" + path)
        self.assertTrue(self.p.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    def test_public_navigation(self):
        p = self.p
        for path in ["careers.html", "index.html"]:
            self.visit(path)
            self.assertIsNone(p.query_selector("header main"))
            if path == "careers.html":
                self.assertTrue(p.evaluate("""() => {
                  const edge = document.querySelector('.cr .hb-card').getBoundingClientRect().right;
                  return [...document.querySelectorAll('.cr h1,.cr .btn')].every(
                    x=>x.getBoundingClientRect().right<=edge && x.scrollWidth<=x.clientWidth+1);
                }"""))
            p.click(".burger")
            p.keyboard.press("Escape")
            self.assertEqual(p.get_attribute(".burger", "aria-label"), "Open menu")
            p.click(".burger")
            p.mouse.click(12, 645)
            self.assertFalse(p.is_visible("#mnav"))
        p.click(".burger")
        p.click('#mnav a[href="#gallery"]')
        self.assertEqual(p.get_attribute(".burger", "aria-expanded"), "false")
        p.click('[data-f="office"]')
        self.assertEqual(p.locator('.g-item:visible').count(), 5)
        p.locator(".g-item:visible").first.click()
        p.click(".lb-next")
        p.keyboard.press("Escape")
        self.assertFalse(p.is_visible("#lightbox"))

    def test_login(self):
        self.visit("login.html")
        p = self.p
        for value in ["demo@", "abc9123456789", "12345"]:
            p.fill("#login", value)
            p.fill("#password", "fixture")
            p.click("#loginButton")
            self.assertTrue(p.is_visible("#loginError"))
            self.assertTrue(p.evaluate("document.activeElement.id==='login'"))
        p.fill("#login", "demo@example.com")
        self.assertFalse(p.is_visible("#loginError"))
        self.assertFalse(any("/auth/v1/token" in url or "lwb_login_email" in url for url in self.remote))
        p.click("#forgotLink")
        p.click("#fpBack")
        p.click("#firstLink")
        p.click("#acBack")
        self.assertTrue(p.is_visible("#loginButton"))

    def test_order_retry(self):
        self.visit("order.html")
        p = self.p
        p.fill("#name", "DEMO")
        self.assertEqual(p.get_attribute(".catalog-help a", "href"), "tel:+919274382694")
        p.click("#retryProducts")
        p.click('[data-step="1"]')
        self.assertEqual(p.input_value("#name"), "DEMO")
        self.assertTrue(p.is_enabled("#send"))
        p.fill("#mobile", "129123456789")
        p.click("#vBtn")
        self.assertIn("10-digit", p.inner_text("#vHint"))
        p.fill("#mobile", "+91 91234 56789")
        p.click("#send")
        self.assertIn("Verify", p.inner_text("#vHint"))
        self.assertFalse(any("web-order-otp" in url or "order_submit" in url for url in self.remote))
        p.click('[data-step="-1"]')
        self.assertTrue(p.is_disabled("#send"))

    def test_warehouse_navigation(self):
        self.visit("tests/gm-menu/fixture.html?role=warehouse")
        p = self.p
        for _ in range(2):
            p.click(".erp-bnav .menu")
            self.assertEqual(p.get_attribute(".erp-burger", "aria-expanded"), "true")
            p.keyboard.press("Escape")
            self.assertFalse(p.is_visible(".gm-sheet"))
        p.click(".erp-burger")
        p.click(".gm-full")
        self.assertTrue(p.evaluate("document.body.classList.contains('side-open')"))
        p.set_viewport_size({"width": 1366, "height": 850})
        p.wait_for_function("!document.body.classList.contains('side-open')")
        self.assertEqual(p.get_attribute(".erp-burger", "aria-expanded"), "false")

    def test_zoom_on_resize(self):
        self.visit("login.html")
        p = self.p
        p.evaluate("""() => {const x=document.createElement('div');x.id='probe';
          x.style.position="fixed";x.style.height='100vh';document.body.appendChild(x)}""")
        p.wait_for_timeout(80)
        self.assertEqual(p.eval_on_selector("#probe", "e=>e.style.height"), "100vh")
        for width in (1440, 390, 1152):
            p.set_viewport_size({"width": width, "height": 850})
            p.wait_for_function("Math.abs(document.querySelector('#probe').getBoundingClientRect().height-innerHeight)<2")

    def test_not_found(self):
        self.visit("404.html")
        for a in self.p.locator("main a").all():
            link = a.get_attribute("href")
            self.assertTrue((ROOT / (link.strip("/") or "index.html")).is_file())


if __name__ == "__main__":
    unittest.main()
