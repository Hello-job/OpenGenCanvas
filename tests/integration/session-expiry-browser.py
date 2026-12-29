"""Run against an isolated Web/API deployment with a disposable test account."""

import os
import time
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright


def verify():
    base = os.environ['TEST_WEB_ORIGIN'].rstrip('/')
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context()
        page = context.new_page()

        def expect_login():
            page.wait_for_url(base + '/login*')
            assert parse_qs(urlsplit(page.url).query).get('returnTo') == ['/account']
            expect(page.locator('[name=email]')).to_be_enabled()

        def login():
            page.locator('[name=email]').fill(os.environ['TEST_EMAIL'])
            page.locator('[name=password]').fill(os.environ['TEST_PASSWORD'])
            page.locator('button[type=submit]').click()
            page.wait_for_url(base + '/account')
            page.get_by_role('button', name='使用情况', exact=True).wait_for()
            page.wait_for_load_state('networkidle')

        def logout():
            response = context.request.post(
                base + '/api/v1/auth/logout', data={},
                headers={'Origin': base, 'X-OpenGenCanvas-Request': '1'},
            )
            assert response.status == 204

        def slow_login(route):
            # Give the previous page enough time to render a transient error, if any.
            time.sleep(0.6)
            route.continue_()

        page.goto(base + '/account')
        expect_login()
        login()
        errors = []
        page.on('console', lambda msg: errors.append(msg.text) if msg.text.startswith('expiry-ui:') else None)
        page.evaluate("""new MutationObserver(() => {
          const error = document.querySelector('[role=alertdialog], [role=alert]')
          if (error) console.log('expiry-ui:', error.innerText)
        }).observe(document.body, {childList: true, subtree: true})""")
        page.route(base + '/login*', slow_login)
        logout()
        page.get_by_role('button', name='使用情况', exact=True).click()
        expect_login()
        assert not errors, errors

        login()
        logout()
        # Headless Chrome keeps tabs focused. Deliver the same event as returning to the tab.
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect_login()
        browser.close()


if __name__ == '__main__':
    verify()
