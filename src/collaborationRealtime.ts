import type { SupabaseClient } from '@supabase/supabase-js'

export type CollaborationPresence = {
  userId: string
  displayName: string
  joinedAt: string
}
export type CollaborationSignal = {
  type: 'playhead' | 'cursor' | 'transport' | 'project-updated'
  userId: string
  time: number
  playing?: boolean
}

export function joinProjectRealtime(
  client: SupabaseClient,
  projectId: string,
  user: { id: string; displayName?: string | null },
  onPresence: (members: CollaborationPresence[]) => void,
  onSignal: (signal: CollaborationSignal) => void,
) {
  const channel = client.channel('project:' + projectId, {
    config: { private: true, presence: { key: user.id } },
  })
  channel.on('presence', { event: 'sync' }, () => {
    const state = channel.presenceState<CollaborationPresence>()
    const members = Object.values(state).flat().filter(member => member.userId !== user.id)
    onPresence(members)
  })
  channel.on('broadcast', { event: 'studio-signal' }, ({ payload }) => {
    const signal = payload as CollaborationSignal
    if (signal && signal.userId !== user.id) onSignal(signal)
  })
  channel.subscribe(async status => {
    if (status === 'SUBSCRIBED') {
      await channel.track({
        userId: user.id,
        displayName: user.displayName?.trim() || 'Artiste',
        joinedAt: new Date().toISOString(),
      } satisfies CollaborationPresence)
    }
  })
  return {
    channel,
    send: (signal: Omit<CollaborationSignal, 'userId'>) =>
      channel.send({ type: 'broadcast', event: 'studio-signal', payload: { ...signal, userId: user.id } }),
    leave: () => client.removeChannel(channel),
  }
}
