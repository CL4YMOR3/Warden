import math
from typing import Iterable


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Returns great-circle distance in meters between two WGS84 coordinates."""
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def check_geofence(
    latitude: float | None,
    longitude: float | None,
    sites: Iterable[tuple[str, str, float, float, float]],
) -> tuple[bool, str | None, str | None, float | None]:
    """Checks if (lat, lon) falls inside any active site (id, name, lat, lon, radius_m).

    Returns (allowed, matched_site_id, nearest_site_name, nearest_distance_m).
    If no sites are configured, returns (True, None, None, None).
    """
    site_list = list(sites)
    if not site_list:
        return True, None, None, None
    if latitude is None or longitude is None:
        return False, None, site_list[0][1], None

    nearest_name: str | None = None
    nearest_dist = float("inf")
    for site_id, name, slat, slon, radius_m in site_list:
        dist = haversine_meters(latitude, longitude, slat, slon)
        if dist < nearest_dist:
            nearest_dist = dist
            nearest_name = name
        if dist <= radius_m:
            return True, site_id, name, round(dist, 2)

    return False, None, nearest_name, round(nearest_dist, 2)
