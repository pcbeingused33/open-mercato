/** @jest-environment node */
import { POST } from '../definitions.batch'

/**
 * Entity metadata saved through the batch endpoint must land in the same
 * organization scope as the field definitions (the selected organization),
 * not in the caller's home organization (issue #11497).
 */

type Where = Record<string, unknown>

const mockEm = {
  begin: jest.fn(async () => {}),
  commit: jest.fn(async () => {}),
  rollback: jest.fn(async () => {}),
  find: jest.fn(async (_entity: unknown, _where: Where) => [] as unknown[]),
  findOne: jest.fn(async (_entity: unknown, _where: Where) => null),
  create: jest.fn((_entity: unknown, data: Where) => ({ ...data })),
  persist: jest.fn(),
  flush: jest.fn(async () => {}),
}

jest.mock('@open-mercato/shared/lib/di/container', () => ({
  createRequestContainer: async () => ({
    resolve: (key: string) => {
      if (key === 'em') return mockEm
      if (key === 'cache') throw new Error('no cache')
      return null
    },
  }),
}))

jest.mock('@open-mercato/shared/lib/auth/server', () => ({
  getAuthFromRequest: async () => ({
    sub: 'user-1',
    tenantId: 'tenant-1',
    orgId: 'org-home',
    roles: ['admin'],
  }),
}))

jest.mock('@open-mercato/core/modules/directory/utils/organizationScope', () => ({
  resolveOrganizationScopeForRequest: async () => ({ tenantId: 'tenant-1', selectedId: 'org-selected' }),
}))

jest.mock('@open-mercato/core/modules/entities/data/entities', () => ({
  CustomEntity: 'CustomEntity',
  CustomFieldDef: 'CustomFieldDef',
  CustomFieldEntityConfig: 'CustomFieldEntityConfig',
}))

jest.mock('../definitions.cache', () => ({
  invalidateDefinitionsCache: jest.fn(),
}))

jest.mock('../../lib/definitions-version', () => ({
  resolveEntityDefinitionsVersion: jest.fn(async () => null),
}))

const makeRequest = (body: unknown) =>
  new Request('http://x/api/entities/definitions/batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('entities/definitions.batch POST entity metadata scope (issue #11497)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockEm.find.mockResolvedValue([] as unknown[])
  })

  it('writes entity metadata to the selected organization, like the field definitions', async () => {
    const response = await POST(makeRequest({
      entityId: 'test:entity',
      definitions: [{ key: 'alpha', kind: 'text' }],
      entityMetadata: { label: 'Selected org label', accessRestricted: true },
    }))

    expect(response.status).toBe(200)
    const entityLookup = mockEm.findOne.mock.calls.find(([entity]) => entity === 'CustomEntity')
    expect(entityLookup?.[1]).toMatchObject({
      entityId: 'test:entity',
      organizationId: 'org-selected',
      tenantId: 'tenant-1',
    })
    const persisted = mockEm.persist.mock.calls.map(([record]) => record)
    const metadata = persisted.find((record) => record.label === 'Selected org label')
    const definition = persisted.find((record) => record.key === 'alpha')
    expect(metadata).toMatchObject({ organizationId: 'org-selected', tenantId: 'tenant-1' })
    expect(definition).toMatchObject({ organizationId: 'org-selected', tenantId: 'tenant-1' })
  })
})
