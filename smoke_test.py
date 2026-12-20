"""Optional browser smoke test: python -m pip install playwright; playwright install chromium.
Start python -m http.server 8765 in this folder before running.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

url = os.environ.get("TINTA_URL", "http://127.0.0.1:8765/")
with sync_playwright() as p:
    options = {"headless": True}
    if os.environ.get("CHROMIUM_PATH"):
        options["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = p.chromium.launch(**options)
    context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.wait_for_function("document.querySelector('#editor').style.paddingTop !== ''")
    editor = page.locator("#editor")
    spot = page.locator("#spotlight")
    editor.click()
    editor.fill("Luz")
    page.wait_for_timeout(160)
    x1 = spot.evaluate("(e) => parseFloat(e.style.left)")
    editor.press("End")
    editor.press_sequentially(" que sigue el cursor")
    page.wait_for_timeout(160)
    x2 = spot.evaluate("(e) => parseFloat(e.style.left)")
    assert x2 > x1 + 40, (x1, x2)
    y_before = spot.evaluate("(e) => parseFloat(e.style.top)")
    scroll_before = editor.evaluate("(e) => e.scrollTop")
    editor.press("Enter")
    page.wait_for_timeout(180)
    x_return = spot.evaluate("(e) => parseFloat(e.style.left)")
    y_after = spot.evaluate("(e) => parseFloat(e.style.top)")
    scroll_after = editor.evaluate("(e) => e.scrollTop")
    assert x_return < x1, (x_return, x1)
    assert abs(y_before-y_after) < 12, (y_before,y_after)
    assert scroll_after > scroll_before+10, (scroll_before,scroll_after)
    editor.press("Home")
    page.wait_for_timeout(160)
    assert spot.evaluate("(e) => parseFloat(e.style.left)") < x1
    editor.fill("")
    page.screenshot(path=str(Path(__file__).parent / "desktop-test.png"))
    page.locator("#docTitle").fill("Primer borrador")
    editor.fill("Hola, mundo.\nEsta es mi máquina.")
    assert page.locator("#words").inner_text() == "6"
    assert page.locator("#characters").inner_text() == str(len("Hola, mundo.\nEsta es mi máquina."))
    page.wait_for_timeout(350)
    page.reload()
    assert editor.input_value() == "Hola, mundo.\nEsta es mi máquina."
    assert page.locator("#docTitle").input_value() == "Primer borrador"
    editor.fill("Una línea de prueba.\n" * 28)
    editor.press("End")
    page.wait_for_timeout(100)
    scroll = editor.evaluate("(e) => e.scrollTop")
    caret = page.evaluate("measureCaret().top - document.querySelector('#editor').scrollTop")
    height = editor.evaluate("(e) => e.clientHeight")
    print(f"Paper scroll={scroll}, caret={caret}, height={height}")
    assert scroll > 400
    expected = page.evaluate("writingLineTop(document.querySelector('#editor').clientHeight, measureCaret().lineHeight)")
    assert abs(caret - expected) < 12, f"Caret {caret} not aligned to {expected}"
    lamp_y = spot.evaluate("(e) => parseFloat(e.style.top)")
    assert abs(lamp_y - (height - 16)) < 12, f"Lamp {lamp_y} not on rail"
    page.locator("#docTitle").fill("Prueba")
    editor.fill("El papel se mueve mientras escribo.\nUna frase a la vez.")
    page.screenshot(path=str(Path(__file__).parent / "typed-test.png"))
    with page.expect_download() as dl:
        page.locator("#menuButton").click()
        page.locator("#exportButton").click()
    assert dl.value.suggested_filename == "Prueba.txt"
    assert Path(dl.value.path()).read_text(encoding="utf-8") == "El papel se mueve mientras escribo.\nUna frase a la vez."
    page.locator("#menuButton").click()
    page.locator("#documentsButton").click()
    page.locator("#newButton").click()
    assert editor.input_value() == ""
    page.locator("#menuButton").click()
    page.locator("#documentsButton").click()
    page.get_by_role("button", name="Prueba", exact=False).first.click()
    assert "El papel" in editor.input_value()
    page.locator("#menuButton").click()
    page.locator("#settingsButton").click()
    page.locator("#deskTheme").select_option("day")
    page.locator('input[name="paperColor"][value="sepia"]').check()
    page.locator("#fontSize").fill("23")
    page.locator("#autoScroll").uncheck()
    page.locator("#testSoundButton").click()
    page.locator("#soundToggle").uncheck()
    page.locator("#settingsDialog").get_by_role("button", name="Cerrar").click()
    assert page.locator("html").get_attribute("data-desk") == "day"
    assert page.locator("html").get_attribute("data-paper") == "sepia"
    assert editor.evaluate("(e) => getComputedStyle(e).fontSize") == "23px"
    page.reload()
    assert page.locator("html").get_attribute("data-desk") == "day"
    assert page.locator("#soundButton").get_attribute("aria-pressed") == "false"
    page.locator("#menuButton").click()
    page.locator("#focusButton").click()
    assert page.locator("#studio").evaluate("(e) => e.classList.contains('is-focused')")
    editor.press("Escape")
    assert not page.locator("#studio").evaluate("(e) => e.classList.contains('is-focused')")
    page.locator("#soundButton").click()
    editor.press("a")
    editor.press("Enter")
    # Print uses the native print dialog, which is replaced here only for assertion.
    page.evaluate("window.print = () => { window.didPrint = true; }")
    page.locator("#menuButton").click()
    page.locator("#printButton").click()
    assert page.evaluate("window.didPrint")
    assert "El papel" in page.locator("#printArea").text_content()
    assert not errors, errors
    # Separate context ensures a clean mobile workspace.
    mobile = browser.new_page(viewport={"width": 390, "height": 740}, is_mobile=True, has_touch=True)
    mobile.goto(url)
    mobile.screenshot(path=str(Path(__file__).parent / "mobile-test.png"))
    assert mobile.evaluate("document.documentElement.scrollWidth === innerWidth")
    mobile.locator("#editor").fill("Una línea en el móvil.")
    assert mobile.locator("#words").inner_text() == "5"
    mobile.locator("#menuButton").click()
    mobile.locator("#settingsButton").click()
    mobile.screenshot(path=str(Path(__file__).parent / "settings-test.png"))
    assert mobile.locator("#settingsDialog").is_visible()
    browser.close()
    print("PASS: typing, counts, paper and moving light, save/reload, TXT export, documents, settings, focus, sound events, print content and mobile.")
