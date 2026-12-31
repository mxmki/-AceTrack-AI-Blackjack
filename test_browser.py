"""Windows CI checks with simulated card detections, a fake tab stream and local ONNX model."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright, expect
from test_server import host


def test_ui():
    with TemporaryDirectory() as folder, host(folder) as s, sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 960})
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.set_default_timeout(8000)
        page.on("dialog", lambda box: box.accept())
        page.goto("http://" + s.address + "/")
        loc = page.locator
        click = lambda key: loc("#" + key).click()
        expect(loc("#provider")).to_contain_text("CPU")
        click("practice")
        expect(loc("#action")).to_have_text("Split")
        expect(loc("#seen")).to_have_text("4")
        expect(loc("#rc")).to_have_text("0")
        click("step")
        expect(loc(".mem.lost")).to_have_count(1)
        hidden_id = loc(".mem.lost").get_attribute("data-id")
        click("rescan")
        click("step")
        expect(loc(".mem.lost")).to_have_count(0)
        expect(loc('.mem[data-id="'+hidden_id+'"]')).to_contain_text("My hand")
        expect(loc("#seen")).to_have_text("4")
        click("step")
        expect(loc("#hands .hand")).to_have_count(3)
        expect(loc("#seen")).to_have_text("4")
        click("step")
        expect(loc(".mem.review")).to_have_count(1)
        loc(".mem.review").click()
        expect(loc("#editor")).to_be_visible()
        page.locator("#rankKeys").get_by_role("button", name="3", exact=True).click()
        click("saveCard")
        expect(loc("#seen")).to_have_text("5")
        expect(loc("#rc")).to_have_text("+1")
        for width in (1440, 1024, 820, 390, 360):
            page.set_viewport_size({"width": width, "height": 900})
            page.wait_for_timeout(70)
            assert page.evaluate("document.body.scrollWidth<=innerWidth+1"), width
            assert page.evaluate("document.querySelector('#stage').clientHeight > 100")
            assert page.evaluate("Array.from(document.querySelectorAll('.panel')).every(x=>x.scrollWidth<=x.clientWidth+2)"), width
        page.set_viewport_size({"width": 1360, "height": 930})
        click("practice")
        expect(loc("#seen")).to_have_text("0")
        # An ordinary user permission prompt is replaced by a synthetic stream only inside the test.
        page.evaluate("""() => {
         const c=document.createElement('canvas'); c.width=800; c.height=400;
         const x=c.getContext('2d'); let i=0;
         window.timer=setInterval(()=>{x.fillStyle=++i%2?'#ddd':'#fff';x.fillRect(0,0,800,400)},65);
         Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>c.captureStream(15)});
        }""")
        click("share")
        expect(loc("#seen")).to_have_text("1")
        expect(loc("#rc")).to_have_text("+1")
        click("pause")
        loc("#overlay").click(position=page.evaluate("""() => {
          const c=document.querySelector('#overlay');return {x:c.clientWidth*.5,y:c.clientHeight*.5}
        }"""))
        expect(loc("#crop")).to_be_visible()
        loc("#rankKeys").get_by_role("button", name="Q", exact=True).click()
        click("saveCard")
        expect(loc("#rc")).to_have_text("-1")
        click("rescan")
        click("pause")
        page.wait_for_timeout(350)
        expect(loc("#seen")).to_have_text("1")
        expect(loc("#rc")).to_have_text("-1")
        click("done")
        expect(loc("#armed")).to_be_visible()
        page.wait_for_timeout(400)
        expect(loc("#seen")).to_have_text("1")
        click("stop")
        click("arm")
        click("add")
        loc("#rankKeys").get_by_role("button", name="5", exact=True).click()
        click("saveCard")
        expect(loc("#rc")).to_have_text("0")
        click("history")
        expect(loc(".logRow")).to_have_count(1)
        loc(".audit summary").click()
        loc("#reference").fill("Q")
        click("compare")
        expect(loc("#comparison")).to_contain_text("1 of 1 hands match")
        loc(".audit summary").click()
        with page.expect_download() as receipt:
            click("json")
        data = json.loads(Path(receipt.value.path()).read_text(encoding="utf-8"))
        assert data["counts"]["seen"] == 2 and not data["practice"]
        assert data["hands"][0]["cards"][0]["r"] == "Q"
        page.keyboard.press("Escape")
        page.reload()
        click("restore")
        expect(loc("#seen")).to_have_text("2")
        click("shoe")
        expect(loc("#seen")).to_have_text("0")
        click("settings")
        loc("#deckN").fill("6")
        click("apply")
        expect(loc("#decks")).to_contain_text("6.00")
        # Exercise the file-input path with a generated WebM made inside Chromium.
        page.evaluate("""async () => {
          const c=document.createElement('canvas'); c.width=640; c.height=360;
          const ctx=c.getContext('2d'), stream=c.captureStream(12);
          const rec=new MediaRecorder(stream, {mimeType:'video/webm'});
          const chunks=[]; rec.ondataavailable=e=>chunks.push(e.data);
          const ready=new Promise(resolve=>{rec.onstop=resolve});
          rec.start();
          for(let i=0; i<16; i++){
            ctx.fillStyle=i%2?'#ddd':'#fff';ctx.fillRect(0,0,640,360);
            await new Promise(r=>setTimeout(r,90));
          }
          rec.stop(); await ready;
          stream.getTracks().forEach(t=>t.stop());
          const dt=new DataTransfer();
          dt.items.add(new File(chunks,'replay.webm',{type:'video/webm'}));
          const v=document.querySelector('#videoFile'); v.files=dt.files;
          v.dispatchEvent(new Event('change'));
        }""")
        expect(loc("#source")).to_have_text("Video review")
        expect(loc("#seen")).to_have_text("1")
        click("stop")
        assert not errors, errors
        print("PASS Windows Chromium: practice, ID recovery, split, pending review, five widths, "
              "local camera fixture, rank correction, hand gate, logging, resume and reset.")
        browser.close()


if __name__ == "__main__":
    test_ui()
