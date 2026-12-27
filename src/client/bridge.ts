export class ClientError extends Error {
  constructor(message: string, public code: string) { super(message); this.name = 'ClientError' }
}
export async function appleClient<T>(action: string, payload?: unknown): Promise<T> {
  if (!window.desktop?.appleClient) throw new ClientError('请在 MiviPlayer 桌面版中连接 Apple Music。', 'desktop-required')
  const reply = await window.desktop.appleClient(action, payload)
  if (!reply.ok) throw new ClientError(reply.error?.message || '暂时无法完成操作，请稍后重试。', reply.error?.code || 'unavailable')
  return reply.data as T
}
