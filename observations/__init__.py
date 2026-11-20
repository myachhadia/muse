"""PR6 observation jobs. Live Muse dispatch is disabled.

The rack's shopping state is a different store. This package does not
connect to a Muse connector, and it does not schedule live refreshes.
"""

LIVE_DISPATCH_ENABLED = False

from observations.service import ObservationService, production_service

__all__ = ["LIVE_DISPATCH_ENABLED", "ObservationService", "production_service"]
