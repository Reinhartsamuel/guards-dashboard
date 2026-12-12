# GUARDS Device Monitor

Python script that captures webcam frames, detects driver distraction using MediaPipe face mesh, and sends reports to the GUARDS dashboard.

## Requirements

- Python 3.8+
- OpenCV (`cv2`)
- MediaPipe (`mediapipe`)
- Requests (`requests`)

Install with:
```bash
pip install opencv-python mediapipe requests
```

## Configuration

All configuration is done via environment variables:

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DEVICE_API_KEY` | **Yes** | — | API key for authenticating with the dashboard (must match `DEVICE_API_KEY` in Vercel env) |
| `DASHBOARD_URL` | No | `https://guards-dashboard.vercel.app/api/reports` | Full URL of the reports API endpoint |
| `DISTRACTION_THRESHOLD` | No | `4.0` | Seconds of sustained distraction before sending a report |
| `MAX_WIDTH` | No | `640` | Max frame width for processing (smaller = faster) |
| `IMAGE_QUALITY` | No | `75` | JPEG quality (1-100) for uploaded screenshots |

## Usage

```bash
export DEVICE_API_KEY=GUARDS2026
export DASHBOARD_URL=https://guards-dashboard.vercel.app/api/reports
python guard_monitor.py
```

Press `q` in the preview window to quit.

## How it works

1. Captures frames from webcam (device 0)
2. Uses MediaPipe Face Mesh to detect face landmarks
3. Calculates head pose offset (nose vs eye center) and vertical position (nose vs chin)
4. If offset exceeds threshold for `DISTRACTION_THRESHOLD` seconds, captures a screenshot and sends a "distracted" report to the dashboard
5. Reports include: timestamp, status ("distracted"), and screenshot image

## Dashboard API

The script sends `multipart/form-data` POST requests to `/api/reports` with:
- `X-Device-Key` header: the `DEVICE_API_KEY`
- Form fields: `time` (ISO 8601), `status` ("distracted"), `image` (JPEG file)

The dashboard stores the image in Supabase Storage and creates a report record in Postgres.