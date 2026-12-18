export class BackendRuntimeConfig {
  // 
  static getBackendSqliteDatabaseLocation(): string {
    return this.requireConfiguredLocation(
      "BACKEND_SQLITE_DATABASE_LOCATION",
      process.env.BACKEND_SQLITE_DATABASE_LOCATION,
    );
  }

  // 
  static get backendSourceStorageLocation(): string {
    return this.getBackendSourceStorageLocation();
  }

  static getBackendSourceStorageLocation(): string {
    return this.requireConfiguredLocation(
      "BACKEND_SOURCE_STORAGE_LOCATION",
      process.env.BACKEND_SOURCE_STORAGE_LOCATION,
    );
  }

  private static requireConfiguredLocation(
    settingName: string,
    value: string | undefined,
  ): string {
    if (value === undefined || value.trim().length === 0 || value.includes("\0")) {
      throw new Error(`${settingName} must be configured with a valid location.`);
    }

    return value;
  }
}
