# WHENABOUTS

![](thumbnail.png)

WHENABOUTS is a website that determines possible times based on written descriptions and clock observations. You can use it here: https://competenter.github.io/WHENABOUTS-voyage/.

## Why

Because people frequently recall time roughly and clocks are sometimes inaccurate, this tool shows what such accounts allow based on the description - it does not create a specific time.

## Features

* Lists all possible times along with an explanation
* Identifies if some information can’t all be true
* Works with inaccurate clocks (reset, drifting, etc.)
* Shows how the results would change if information was incorrect

Please note: Your answers determine the accuracy of the tool’s output.

## Using the tool

You can open the tutorial or a sample, or add events and describe what you know. Using a draggable handle on the timeline, you can attempt different times. You can also save investigations to your computer or browser.

## Run locally

You need Node.js (version 26 was tested):

```bash
npm ci
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

The output will be located in `dist/`.

## AI use

AI tools wrote the code and were also used for debugging: tracing the causes of faults, fixing them and checking the fixes with tests.
