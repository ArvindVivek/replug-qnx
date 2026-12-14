# YouTube: Replug demo video

## Upload sheet

**Title** (under 100 characters)

Replug: AI-planned EV charging retries under a QNX 8.0 deadline

**Description**

Replug is car-side software for EV fast charging that I built on QNX 8.0. When a charging session fails to start at a working charger, the car asks an AI planner for better settings for the next try, while a QNX timer gives it 8 seconds at most and fixed safety checks written in C decide whether its plan is allowed to run at all. If the AI is late, wrong or offline, the car falls back to the ChargeX Seamless Retry table, so the AI can never make a retry less safe.

Six of the eleven scenes are cut from one continuous screen recording made on QNX 8.0, running as an x86_64 guest in a QEMU/KVM virtual machine (inside WSL2 on Windows 11), so no car hardware was involved and the charger is a message-level simulation. A script typed the commands. The first plan in the recording comes from a live model call; the late plan is a recorded answer replayed on purpose, held past the deadline. The other five scenes are graphics drawn from the measured results, and the 10 of 10 result comes from a single live test run, which the video says on screen.

0:00 The problem
0:12 Live on QNX
0:31 A live retry
0:50 The design
1:03 The deadline
1:23 The fallback
1:38 Safety
1:55 The security policy
2:08 The result
2:25 Measured on QNX
2:38 Open source

The code, the test cases and every measured number are in the public repo: https://github.com/ArvindVivek/replug-qnx

Built for the QNX Global Hackathon.

**Tags**

QNX, QNX 8.0, QNX Neutrino, RTOS, EV charging, electric vehicles, ISO 15118, automotive software, embedded C, real-time, Claude, AI safety, QEMU, hackathon

**Visibility:** Public (Devpost rejects unlisted and private videos)

**Category:** Science & Technology

**Made for kids:** No

**Thumbnail:** `media/thumbnail.png` (1280x720, 16:9)

**File:** `video/out/replug-demo-nosubs.mp4` (voice, no burned captions), plus `video/out/replug-demo.srt`
added as the YouTube caption track. The same build also writes `video/out/replug-demo.mp4` (voice and burned
captions), a backup.

## Upload steps

All paths are inside the repo, `/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/replug-qnx`.

The film is built with my recorded voice and runs 2:51.9. The file to upload is `video/out/replug-demo-nosubs.mp4`, and the captions are in `video/out/replug-demo.srt`.

1. Upload `video/out/replug-demo-nosubs.mp4` to YouTube.
2. Paste the title, description and tags from above, and set the thumbnail to `media/thumbnail.png`.
3. Set Category to Science & Technology and Made for kids to No.
4. Under Subtitles choose Add language > English > Upload file > "With timing", and pick `video/out/replug-demo.srt`.
5. Set Visibility to Public.
6. Paste the video URL under "Demo video URL" in `docs/SUBMISSION.md` and into the Devpost form.

To rebuild the same film, run `npm --prefix video ci` and then `npm --prefix video run render`. It uses the committed `video/voiceover.mp3` and `video/voice-splits.json`.
