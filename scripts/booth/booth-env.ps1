# Shared by start-booth.ps1 and wipe-booth.ps1 (dot-sourced): the one place the
# booth database address lives, so the two scripts can never point at different databases.
$DbPort     = 55434
# Throwaway local credentials for the booth container only (bound to 127.0.0.1).
$BoothDbUrl = "postgresql+psycopg://hirdup:booth@127.0.0.1:$DbPort/hirdup_booth"
