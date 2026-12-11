# YouTube: Replug demo video

## Upload sheet

**Title** (under 100 characters)

Replug: AI-planned EV charging retries under a QNX 8.0 deadline

**Description**

Replug is car-side software for EV fast charging that I built on QNX 8.0. When a charging session fails to start at a working charger, the car asks an AI planner for better settings for the next try, while a QNX timer gives it 8 seconds at most and fixed safety checks written in C decide whether its plan is allowed to run at all. If the AI is late, wrong or offline, the car falls back to the ChargeX Seamless Retry table, so the AI can never make a retry less safe.

Everything you see in the terminal was recorded on QNX 8.0 running as an x86_64 guest in a QEMU/KVM virtual machine (inside WSL2 on Windows 11), which means no car hardware was involved. The first plan in the recording comes from a live model call; the late plan is a recorded answer replayed on purpose, held past the deadline. The 10 of 10 result comes from a single live test run, which the video says on screen.

The code, the test cases and every measured number are in the public repo: https://github.com/ArvindVivek/replug-qnx

Built for the QNX Global Hackathon.

**Tags**

QNX, QNX 8.0, QNX Neutrino, RTOS, EV charging, electric vehicles, ISO 15118, automotive software, embedded C, real-time, Claude, AI safety, QEMU, hackathon

**Visibility:** Public (Devpost rejects unlisted and private videos)

**Category:** Science & Technology

**Made for kids:** No

**Thumbnail:** `media/thumbnail.png` (1280x720, 16:9)

**File:** `video/out/replug-demo-draft-nosubs.mp4` (voice, no burned captions), plus `video/out/replug-demo-draft.srt`
added as the YouTube caption track. The same build also writes `video/out/replug-demo-draft.mp4` (voice and burned
captions), which is the one to measure for length.

## Owner steps

All commands run on the Mac from the repo root unless they say `cd video`. Full details are in `video/README.md`,
"Record and rebuild on the Mac".

1. **Record the voice.** Read `docs/voiceover-script.md`, section "The script", from the first paragraph to the last
   in one take (11 paragraphs, one per scene). Pause about 2 seconds between paragraphs and keep pauses inside a
   paragraph under a second; leave about a second of silence at the start and the end. If a sentence goes wrong,
   pause 2 seconds and read the whole paragraph again, then cut the bad take out before building. Save the file
   as `video/voiceover.mp3` (if you record in Voice Memos, drag it to Downloads first, then copy it into `video/`).

2. **Build the video with the voice.**

   ```
   cd video
   npm ci
   npm run voice       # optional: checks the paragraph split and prints the scene table, no render
   npm run render      # voice step, then render; about 2 minutes
   ```

   Output: `video/out/replug-demo-draft-nosubs.mp4` (voice, no captions), `video/out/replug-demo-draft.mp4` (voice and
   burned captions) and `video/out/replug-demo-draft.srt`. If the voice step stops because it found the wrong number
   of paragraphs, it prints the gaps and a suggested command. Run `npm --prefix video run voice -- --min-silence 1.4`
   until it passes, then add `"voice": { "minSilence": 1.4 }` to `video/kit.config.json`, because render runs the voice
   step again without the flag, and render again (see "Fix a mis-split" in `video/README.md`). The step itself fails if the film would run over 2:58.

3. **Check the length is under 3:00.**

   ```
   ffprobe -v error -show_entries format=duration -of csv=p=0 video/out/replug-demo-draft.mp4
   ```

   It prints seconds; anything under 180 is fine (with the placeholder voice the film is 175.7).

4. **Upload.** Upload `video/out/replug-demo-draft-nosubs.mp4` to YouTube with the title, description, tags and
   thumbnail above, add `video/out/replug-demo-draft.srt` as the captions, set it to **Public**, and paste the URL into "Demo video URL" in `docs/SUBMISSION.md` and on Devpost.
   Commit `video/voiceover.mp3` and `video/src/voice-timing.json` so the repo rebuilds the same video.
