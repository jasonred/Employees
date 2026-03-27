# Employees

A simple Electron desktop application.

## Prerequisites

- Node.js 18+ (recommended)
- npm

## Getting Started

1. Install dependencies:

```bash
npm install
```

2. Start the app:

```bash
npm start
```

## Build

Create a Windows distribution package:

```bash
npm run dist
```

Build artifacts are generated in the `dist/` folder:

- `*.zip` portable package
- `win-unpacked/` directory build

## Project Structure

- `main.js` - Electron main process entry.
- `preload.js` - Preload script for secure renderer access.
- `renderer/` - Frontend files (`index.html`, `styles.css`, `app.js`).

## Notes

- `node_modules/` is excluded via `.gitignore`.
- Build output folders (like `dist/`) are also ignored.
