# Contributing to APEX

- No dependencies: plain HTML/CSS/JS with classic `<script>` tags so `app/index.html` works over `file://`. Python tooling uses the standard library only.
- Put maths in `app/js/engine.js` (pure functions, UMD) and test it in `tests/engine.test.js`. Keep `app/js/app.js` for DOM and drawing.
- Run `npm test` (Node `--test` + Python `unittest`) before submitting. Add a test for every behaviour change.
- Data: never hand-edit `app/data/session_<key>.js`; regenerate it with `python3 tools/fetch_openf1.py --session <key> --drivers <a>,<b>`. Any synthetic data must be labelled as synthetic in the data and the UI.
- Wording in generated text must describe measurements ("the speed trace shows…"), not causes.
- Accessibility: every control needs a label, focus must stay visible, respect `prefers-reduced-motion`.
