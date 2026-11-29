"""LiDAR metadata and file endpoints; access comes from the parent map."""

import hashlib

from fastapi import Depends, File, Form, HTTPException, Path, Response, UploadFile
from psycopg import Connection
from psycopg.errors import RaiseException

from ..auth import get_current_user_id
from ..database import get_connection
from ..entity_routes import make_router
from ..schemas import LidarInput

MAX_LIDAR_BYTES = 100 * 1024 * 1024
LIDAR_RESPONSE_COLUMNS = [
    "lidar_id",
    "map_id",
    "uploaded_by",
    "file_location",
    "file_format",
    "uploaded_at",
    "file_size_bytes",
    "sha256",
]

router = make_router(
    "lidar",
    "lidar_data",
    "lidar_id",
    LidarInput,
    None,  # Use map ownership rather than a direct ownership column.
    response_columns=LIDAR_RESPONSE_COLUMNS,
    filter_by_map=True,
)


@router.post("/upload", status_code=201)
async def upload_lidar(
    file: UploadFile = File(...),
    map_id: int = Form(gt=0),
    user: int = Depends(get_current_user_id),
    connection: Connection = Depends(get_connection),
):
    filename = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if not filename or extension not in {"las", "laz"} or len(filename) > 255:
        raise HTTPException(415, "LiDAR file must be a LAS or LAZ file.")

    data = await file.read(MAX_LIDAR_BYTES + 1)
    if len(data) > MAX_LIDAR_BYTES:
        raise HTTPException(413, "LiDAR file is too large.")
    if len(data) < 4 or data[:4] != b"LASF":
        raise HTTPException(415, "File does not have a LAS/LAZ header.")

    file_format = extension.upper()
    sha256 = hashlib.sha256(data).hexdigest()

    try:
        with connection.transaction():
            row = connection.execute(
                "CALL public.create_lidar_upload("
                "%s, %s, %s, %s, %s, %s, NULL)",
                (
                    user,
                    map_id,
                    filename,
                    file_format,
                    data,
                    sha256,
                ),
            ).fetchone()
    except RaiseException as error:
        if error.sqlstate == "P0002":
            raise HTTPException(404, "Map not found.") from None
        if error.sqlstate == "22023":
            raise HTTPException(
                422,
                str(error).split("CONTEXT:")[0].strip(),
            ) from None
        raise

    if row is None:
        raise HTTPException(404, "Map not found.")
    if "p_row" in row:
        row = row["p_row"]
    return row


@router.get("/{lidar_id}/file")
def download_lidar(
    lidar_id: int = Path(gt=0),
    user: int = Depends(get_current_user_id),
    connection: Connection = Depends(get_connection),
):
    # set connection timeout cieling at a minute may change later, probably gonna change las in drone controls to laz.
    connection.execute("SET statement_timeout = 600000")
    row = connection.execute(
        """
        SELECT file_data, file_format
        FROM public.lidar_data
        WHERE lidar_id = %s
          AND file_data IS NOT NULL
          AND file_size_bytes IS NOT NULL
          AND map_id IN (
              SELECT map_id FROM public.maps WHERE created_by = %s
          )
        """,
        (lidar_id, user),
    ).fetchone()

    if row is None:
        raise HTTPException(404, "Lidar file not found.")

    return Response(
        content=row["file_data"],
        # needed to return something for download
        media_type="application/octet-stream",
    )