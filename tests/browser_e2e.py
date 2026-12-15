"""Run the actual static app against a temporary loopback server and verify downloads."""
import argparse
import json
import os
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from datalens.verify import verify


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def exercise(page, url, screenshots):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(7000)
    page.set_viewport_size(dict(width=1440, height=1100))
    locate = page.locator

    def click(action):
        locate('[data-act="' + action + '"]:visible').first.click()

    def download(selector):
        with page.expect_download() as result:
            locate(selector).first.click()
        return result.value.path()

    def capture(view):
        if not screenshots:
            return
        images = ROOT / 'docs/images'
        images.mkdir(parents=True, exist_ok=True)
        for code, suffix in [('zh-CN', 'zh'), ('en', 'en')]:
            if code == 'en':
                locate('[data-act="set-language"][data-value="en"]:visible').first.click()
            expect(locate('html')).to_have_attribute('lang', code)
            path = images / f'{view}-{suffix}.png'
            if view == 'overview':
                box = locate('#view .panel:has([data-act="inspect-quality"])').first.bounding_box()
                page.screenshot(path=path, clip=dict(x=0, y=0, width=1440, height=round(box['y']+box['height']+12)))
            else:
                locate('.panel:has(#solver-result) h2').first.click()
                locate('.panel:has(#solver-result)').screenshot(path=path, style='.tour-next {visibility:hidden}')
        locate('[data-act="set-language"][data-value="zh-CN"]:visible').first.click()

    page.goto(url)
    expect(locate('#view')).to_contain_text('6.67 USD')
    capture('overview')
    click('toggle-theme')
    expect(locate('html')).to_have_attribute('data-theme', 'dark')
    click('toggle-theme')
    with ZipFile(download('a[download]')) as source:
        assert source.testzip() is None
        assert 'datalens-ai/datalens/verify.py' in source.namelist()
        assert not any('/downloads/' in p or p.endswith('.sqlite3') for p in source.namelist())
    page.goto(url + '#mix')
    locate('#solver-budget').fill('154')
    locate('#solver-preclean').check()
    expect(locate('#solver-result')).to_contain_text('100.0%')
    expect(locate('[data-act="use-solver"]')).to_have_count(0)
    locate('#solver-rectified').uncheck()
    expect(locate('#solver-result')).to_contain_text('90 USD')
    expect(locate('[data-act="use-solver"]')).to_have_count(1)
    # Exercise the permanent workspace, including the worker and an IndexedDB round trip.
    page.goto(url + '#overview')
    locate('[data-act="inspect-quality"]').nth(1).click()
    locate('[data-ql="preview"]').click()
    locate('[data-ql="apply"]').click()
    expect(locate('#toast')).to_contain_text('RUN-002')
    page.goto(url + '#issues')
    click('fix')
    click('apply-fix')
    expect(locate('#toast')).to_contain_text('RUN-003')
    page.goto(url + '#mix')
    locate('#solver-mode').select_option('full')
    expect(locate('.sandbox-metrics')).to_contain_text('154 USD')
    click('use-solver')
    click('save-mix')
    expect(locate('#toast')).to_contain_text('RUN-004')
    page.reload()
    expect(locate('.receipt-total')).to_contain_text('154 USD')
    assert verify(download('[data-download-training]'))['net_new'] == 17
    page.goto(url + '?tour=pricing#procurement')
    expect(locate('tr[data-quote-index="1"] [data-p-cell="amount"]')).to_have_text('45')
    page.goto(url + '?tour=evidence#qa')
    expect(locate('#modal')).to_contain_text('loading bay')
    expect(locate('#modal')).not_to_contain_text('555-0146')
    page.goto(url + '?tour=sandbox#mix')
    expect(locate('#solver-budget')).to_have_value('90')
    expect(locate('.sandbox-metrics')).to_contain_text('78.6%')
    capture('simulator')
    for limit, score in [('134', '90.3%'), ('154', '100.0%')]:
        click('next-budget')
        expect(locate('#solver-budget')).to_have_value(limit)
        expect(locate('.sandbox-metrics')).to_contain_text(score)
    expect(locate('.budget-next')).to_have_count(0)
    click('tour-export')
    expect(locate('.receipt-total')).to_contain_text('154 USD')
    expect(locate('.delivery-counts b')).to_have_text(['31', '31', '31', '17'])
    for fmt in ('ChatML', 'ShareGPT', 'Alpaca'):
        locate('[data-training-format]').select_option(fmt)
        path = download('[data-download-training]')
        summary = verify(path)
        assert (summary['format'], summary['train'], summary['validation']) == (fmt, 28, 3)
        with ZipFile(path) as archive:
            manifest = json.loads(archive.read('dataset_manifest.json'))
            assert manifest['purchase']['total_cost'] == 154
    locate('[data-training-weight="shipping"]').fill('0')
    expect(locate('[data-export-gaps]')).to_contain_text('14')
    assert verify(download('[data-download-training]'))['net_new'] == 7
    locate('.mix-footer [data-act="report"]').click()
    expect(locate('#modal')).to_contain_text('154 USD')
    report = json.loads(download('#modal [data-act="json"]').read_text())
    assert 'rows' not in report['task']['procurement']['history'] and 'benchmarks' not in report['task']
    assert report['purchase'] == manifest['purchase'] and report['portfolio']['total'] == 31
    locate('.mix-footer [data-act="report"]').click()
    assert '154 USD' in download('#modal [data-act="md"]').read_text()
    click('save-mix')
    expect(locate('#view')).to_contain_text('沿用保存组合时的报价')
    locate('nav a[href="#procurement"]').first.click()
    locate('[data-p-price]').first.fill('33')
    locate('nav a[href="#mix"]').first.click()
    expect(locate('.receipt-total')).to_contain_text('154 USD')
    click('save-mix')
    expect(locate('.receipt-total')).to_contain_text('167 USD')
    page.set_viewport_size(dict(width=390, height=844))
    for suffix in ('', '#mix', '#procurement'):
        page.goto(url + suffix)
        locate('#view .panel').first.wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), suffix
    assert not errors, errors
    print('PASS · pricing, masked evidence, forecasts, budgets, saved quotes, 3 ZIP formats, sampling, reports and mobile width')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshots', action='store_true')
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=ROOT / 'dist')) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as api:
                browser = api.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
                exercise(browser.new_page(locale='zh-CN', color_scheme='light'),
                         f'http://127.0.0.1:{server.server_port}/', args.screenshots)
                browser.close()
        finally:
            server.shutdown()


if __name__ == '__main__':
    main()
