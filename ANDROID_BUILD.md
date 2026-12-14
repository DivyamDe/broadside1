# Build Broadside Android APK with Codemagic

This project is a Vite + React game with a Node/Express + WebSocket multiplayer server.
Capacitor packages the web client as an Android app. The multiplayer server is NOT bundled
into the APK and must be deployed separately for online multiplayer. The client reads
`VITE_GAME_SERVER_URL` at build time for its API and WebSocket endpoint.

## Build the APK

1. Push the complete project to a GitHub repository (keep `codemagic.yaml` at repository root).
2. In Codemagic, add the GitHub repository and select the `broadside-android` workflow.
3. In Codemagic, open the app's environment variables and add `VITE_GAME_SERVER_URL`
   with the HTTPS base URL of your deployed Broadside Node/WebSocket server (for example,
   `https://your-server.example.com`; do not include `/ws`). This is required for the
   Android app to connect to multiplayer.
4. Start the build. Download the APK from the build's Artifacts section.
5. The workflow creates a debug APK for testing. For Play Store distribution, configure
   Android signing in Codemagic and build a signed release APK/AAB.

## Multiplayer server

`server.ts` runs the Express API and WebSocket game server. Deploy this Node.js service
separately on a host that supports persistent WebSocket connections. Configure the client
to connect to that server before expecting online multiplayer to work. A static APK build
does not automatically host `server.ts`.

## Local preparation on Cutefish OS

You only need Git and a browser to upload the project. You do not need Android Studio or
a local Android emulator. If using the terminal:

    sudo apt update
    sudo apt install git unzip -y

## Notes

- Keep API secrets out of the APK and out of GitHub. Anything prefixed with `VITE_` is
  embedded into the client bundle and is public.
- The first cloud build may take longer while Android dependencies are downloaded.
- This workflow builds a debug APK for testing, not a Play Store-ready signed release.
