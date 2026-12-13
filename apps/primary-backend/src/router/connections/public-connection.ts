export function publicConnection<T extends { encryptedCredentials: string }>(
  connection: T,
) {
  const { encryptedCredentials: _secret, ...safe } = connection;
  return safe;
}
