# Bullet Journal

A local-first bullet journal for tracking daily work, weekly placeholders, monthly placeholders, notes, attachments, history, reports, and storage usage.

## Features

- Daily, weekly, and monthly task sections
- Complete, cross out, edit, and move tasks between sections
- Automatic carry-forward for unfinished daily tasks
- Markdown notes and local attachments per task
- Weekly and monthly reports with completion ratio, crossed count, and moved-without-completion count
- JSON backup export/import
- Browser storage usage estimate and cleanup tools
- Static hosting on GitHub Pages

## Local Use

Open `index.html` directly, or serve the folder with any static server.

## Publish With GitHub Pages

1. Create a public GitHub repo named `bullet-journal`.
2. Push this folder to the `main` branch.
3. In GitHub, open `Settings -> Pages`.
4. Set the source to `GitHub Actions`.
5. The included workflow will publish the static app after each push to `main`.

The app stores data in the browser on each device. Use `Export backup` before clearing browser data or switching computers.
