# AceTrack 6

Local blackjack practice and video review for Windows. AceTrack tracks visible cards across frames, keeps a Hi-Lo ledger and lets you correct a card without giving it a new identity.

[Download the Windows source ZIP](https://github.com/mxmki/-AceTrack-AI-Blackjack/archive/refs/heads/main.zip) · [Windows checks](https://github.com/mxmki/-AceTrack-AI-Blackjack/actions/workflows/checks.yml) · [Model setup check](https://github.com/mxmki/-AceTrack-AI-Blackjack/actions/workflows/setup.yml)

## Open the app

1. Extract the ZIP into a new writable folder. Leave any older installation alone.
2. For automatic recognition, put the original **AceTrack Fusion 5.x OneClick ZIP** in Downloads or next to **START.bat**. You can also drop that ZIP or the extracted old folder onto **START.bat**. The two original rank checkpoints, **best (4).pt** and **best (3).pt**, work in Downloads or the models folder. The primary checkpoint is required for detection. The second is optional.
3. Double-click **START.bat**. Use 64-bit Python 3.12 and Chrome or Edge. If needed, install Python from [python.org](https://www.python.org/downloads/windows/). The first setup installs dependencies and converts recognized checkpoints on CPU. Allow several minutes and a few GB of free space. Later launches reuse the installed environments. Keep the console open while using the app.
4. Choose **Open video** for a recording or **Share table** for a permitted practice tab. Pick the tab showing cards, keeping the monitor itself out of the capture. Check the status badge for **CPU** or **DirectML**.

The public ZIP contains the application source and Windows launchers. Trained weights, user footage and real session logs stay private. If you have no models, open **index.html** directly to try the built-in replay and manual controls. **START_MANUAL.bat** also enables a separate JSONL session file. **START_CPU.bat** avoids GPU inference.

## Verify tracking first

Select **Practice replay**. The sample shows a dealer six, a pair of eights and another seat's king. The count starts at zero with four visible cards. Choose **Cover card**, **Reveal card**, then **Split pair**. The card IDs should stay the same through all three actions. Choose **Deal a card**, click the yellow three and confirm it. The running count should be +1 with five cards. Practice uses a separate shoe and never writes events into the live log.

## Calibrate and review

- **Table area** crops detection to your rectangle. Include every seat you want counted. **Dealer** sets the dealer zone. **My path** draws the exact stroke a card box must touch for player ownership. The default seat rectangle applies until a path exists. Other seats still affect the count. Recalibrate when the video layout changes.
- **Confirm split** keeps the two existing IDs and creates a second hand. Draw the two paths for later cards. If cards cross or look identical, open their memory entries and confirm the assignments.
- Select a green or yellow box, or a card under **Card memory**, to correct its rank and hand. Manual ranks are locked. Check the best saved crop when available. If a detection could belong to a covered card, use **Use previous ID** after reviewing it. **Remove card** reverses its count and suppresses the box while it stays visible.
- **Rescan** clears unconfirmed candidates and retains confirmed cards. **Hand done** closes the hand once and preserves the shoe. It waits for three empty detections before rearming during capture. Use **Scan now** only after the old deal is gone. The optional automatic close requires a dealer card, two player cards and at least ten empty detection frames spanning 2.2 seconds. Detection failures can trigger it, so it starts off.
- **New shoe** resets the current count and archives the previous shoe. Use it on a shuffle, when starting an unrelated recording, or if you change tables. A seek across recorded hands starts a new shoe after confirmation.
- In **History**, open **Check this shoe against a recording**. Enter one line per finished hand of the current shoe. Enter all ranks together, for example `6 8 8 K`, or separate dealer, hand A, hand B and other seats with pipes, for example `6 | 8 8 | - | K`. Rank order within each group is ignored. The comparison reports mismatches, missing ranks, extra ranks and count drift. It evaluates the final log, including manual corrections. To test recognition alone, do a pass without corrections.
- Export **Session JSON** or **Cards CSV**. Browser storage offers recovery of the current shoe and up to three prior shoes. The local server creates a new **sessions/** event file each run. It records decisions and counts. Captured frames stay in memory. Use the same browser and address to resume.

## Recognition and memory

This is a new implementation of the AceTrack workflow. It reuses the previous rank models and starts a local service at `http://127.0.0.1:8766/`. Built-in browser capture replaces the extension for this version. The app accepts one inference request at a time. A separate CPU worker checks uncertain primary detections when a second model is available. The detector ignores blank cards. Confirmation uses a fast two-frame vote at 92%, a three-frame vote with an 82% floor and 86% mean, or three matching votes in four observations with an 84% mean. Persistent conflict needs review.

The tracker adapts [WorldTrace, Algorithm 1](https://arxiv.org/html/2608.07408v2) from Wu et al., [Addressable Memory for Video World Models](https://research.nvidia.com/labs/sil/projects/WorldTrace/). A card keeps six recent views, up to four summary slots and a best view. Normalized grayscale crops provide canonical keys and values. The cache compares possible merges and evictions by their effect on sampled attention outputs. Relative rotary positions are assigned at read time. Appearance is one input to spatial, one-to-one matching. The original paper studies video generation. AceTrack uses its own patch descriptors, frequencies, thresholds and matching logic. It runs no NVIDIA world-model weights. No accuracy metric from that paper applies to blackjack.

Use your own trusted weights. The importer checks the two known PT file digests before export in a dedicated environment. A different model can be supplied as **models/primary.onnx** and optionally **models/secondary.onnx**. Use a raw Ultralytics YOLO11 detection export with 640px, float32 NCHW, batch 1, no integrated NMS. Include rank names in the metadata. The fallback order is `10 2 3 4 5 6 7 8 9 A J K Q blank`. DirectML sessions run sequentially with memory patterns disabled. If automatic detection does not start, check the launcher messages, try **START_CPU.bat**, or verify the file names and digests in **launch.py**.

## Limits

A card that disappears, moves far or overlaps a look-alike may require manual linking. A hidden rank is never inferred from the other cards. Check identities and the running count against a recording before relying on the results. The app cannot control a table or place bets.

Strategy assumes multi-deck blackjack, no surrender, one split, one card on split aces and a dealer upcard. Dealer soft 17 and double after split are configurable. Unresolved player or dealer cards pause strategy. The estimated cut marker does not remove undealt cards from true count. The practice stake defaults to one unit. Optional caps use the floored true count bounded between one and the selected cap. These displays make no claim about profit.

## Development checks

Run `node test-tracker.js` for deterministic tracking and replay cases. Windows CI also runs `python -m unittest -v test_server` with the CPU requirements and ONNX 1.18, then `python test_browser.py` with Playwright Chromium. A separate setup workflow uses a generated, untrained YOLO11 model. Tests use synthetic data. Actual rank accuracy and speed depend on your weights, input and hardware.
