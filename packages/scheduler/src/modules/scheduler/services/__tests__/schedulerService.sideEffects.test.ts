import { SchedulerService, type ScheduleRegistration } from '../schedulerService'
import type { EntityManager } from '@mikro-orm/core'
import type { AwilixContainer } from 'awilix'
import type { ScheduledJob } from '../../data/entities.js'
import { invalidateCrudCache } from '@open-mercato/shared/lib/crud/cache'

jest.mock('@open-mercato/shared/lib/crud/cache', () => ({
  ...jest.requireActual('@open-mercato/shared/lib/crud/cache'),
  invalidateCrudCache: jest.fn().mockResolvedValue(undefined),
}))

jest.mock('@open-mercato/shared/lib/logger', () => {
  const mocked = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    child: jest.fn(),
  }
  mocked.child.mockImplementation(() => mocked)
  return { createLogger: jest.fn(() => mocked) }
})

const invalidateCrudCacheMock = invalidateCrudCache as jest.Mock

describe('SchedulerService CRUD side effects', () => {
  let forkedEm: jest.Mocked<EntityManager>
  let dataEngine: { markOrmEntityChange: jest.Mock; flushOrmEntityChanges: jest.Mock }
  let container: AwilixContainer
  let service: SchedulerService

  const registration: ScheduleRegistration = {
    id: 'module-schedule-1',
    name: 'Module schedule',
    scopeType: 'tenant',
    tenantId: 'tenant-1',
    scheduleType: 'interval',
    scheduleValue: '15m',
    targetType: 'queue',
    targetQueue: 'module-queue',
    sourceModule: 'example',
  }

  beforeEach(() => {
    jest.clearAllMocks()
    forkedEm = {
      findOne: jest.fn(),
      create: jest.fn((_entity: unknown, data: Record<string, unknown>) => ({ ...data })),
      persist: jest.fn(),
      remove: jest.fn(),
      flush: jest.fn().mockResolvedValue(undefined),
      isInTransaction: jest.fn().mockReturnValue(false),
      begin: jest.fn().mockResolvedValue(undefined),
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
      getTransactionContext: jest.fn().mockReturnValue(undefined),
      getConnection: jest.fn().mockReturnValue({ execute: jest.fn().mockResolvedValue([]) }),
      count: jest.fn(),
      find: jest.fn(),
    } as any
    forkedEm.remove.mockReturnValue(forkedEm as any)
    dataEngine = {
      markOrmEntityChange: jest.fn(),
      flushOrmEntityChanges: jest.fn().mockResolvedValue(undefined),
    }
    container = {
      resolve: jest.fn((name: string) => {
        if (name === 'dataEngine') return dataEngine
        throw new Error(`unexpected resolve: ${name}`)
      }),
    } as unknown as AwilixContainer
    const em = { fork: jest.fn(() => forkedEm) } as unknown as EntityManager
    service = new SchedulerService(() => em, undefined, container)
  })

  const expectSideEffects = (action: 'created' | 'updated' | 'deleted') => {
    expect(dataEngine.markOrmEntityChange).toHaveBeenCalledWith(expect.objectContaining({
      action,
      identifiers: { id: 'module-schedule-1', organizationId: null, tenantId: 'tenant-1' },
      indexer: { entityType: 'scheduler:scheduled_job' },
    }))
    expect(dataEngine.flushOrmEntityChanges).toHaveBeenCalled()
    expect(invalidateCrudCacheMock).toHaveBeenCalledWith(
      container,
      'scheduler.job',
      { id: 'module-schedule-1', organizationId: null, tenantId: 'tenant-1' },
      'tenant-1',
      expect.any(String),
    )
  }

  it('indexes the row and invalidates the jobs cache when register() creates a schedule', async () => {
    forkedEm.findOne.mockResolvedValue(null)

    await service.register(registration)

    expectSideEffects('created')
  })

  it('emits updated side effects when register() updates an existing schedule', async () => {
    forkedEm.findOne.mockResolvedValue({
      id: 'module-schedule-1',
      tenantId: 'tenant-1',
      organizationId: null,
      sourceType: 'module',
      isEnabled: true,
    } as unknown as ScheduledJob)

    await service.register({ ...registration, name: 'Renamed' })

    expectSideEffects('updated')
  })

  it('emits updated side effects from update()/disable()', async () => {
    forkedEm.findOne.mockResolvedValue({
      id: 'module-schedule-1',
      tenantId: 'tenant-1',
      organizationId: null,
      sourceType: 'module',
      isEnabled: true,
    } as unknown as ScheduledJob)

    await service.disable('module-schedule-1')

    expectSideEffects('updated')
  })

  it('emits deleted side effects from unregister()', async () => {
    forkedEm.findOne.mockResolvedValue({
      id: 'module-schedule-1',
      tenantId: 'tenant-1',
      organizationId: null,
    } as unknown as ScheduledJob)

    await service.unregister('module-schedule-1')

    expectSideEffects('deleted')
  })

  it('runs side effects after the caller commit when registering inside a caller transaction', async () => {
    forkedEm.findOne.mockResolvedValue(null)
    const callbacks: Array<() => Promise<void>> = []

    await service.register(registration, { em: forkedEm, afterCommit: (cb) => callbacks.push(cb) })

    expect(dataEngine.markOrmEntityChange).not.toHaveBeenCalled()
    expect(callbacks).toHaveLength(1)
    await callbacks[0]()
    expectSideEffects('created')
  })

  it('does not throw when side effects fail', async () => {
    forkedEm.findOne.mockResolvedValue(null)
    dataEngine.flushOrmEntityChanges.mockRejectedValue(new Error('index down'))

    await expect(service.register(registration)).resolves.toBeUndefined()
  })
})
