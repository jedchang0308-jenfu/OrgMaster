import { projetDirectory } from './projetCompatibility'
import type { Connect, Plugin } from 'vite'
import { verifiedGovernanceActor } from './orgmasterRequestIdentity'
import { UserDirectoryError, type createUsersService } from './orgmasterUsers'
import { USER_SYSTEMS, type UserSystemId } from '../src/governance/users'
export const USERS_PATH = '/api/orgmaster/users/v1'
export function createUsersMiddleware(service?: ReturnType<typeof createUsersService>): Connect.NextHandleFunction {
  return (request, response, next) => {
    const url = new URL(request.url ?? '/', 'http://orgmaster.local')
    if (url.pathname !== USERS_PATH) return next()
    const run = async () => {
      const actor = verifiedGovernanceActor(request)
      if (!actor) throw new UserDirectoryError(401, 'IDENTITY_CONTEXT_REQUIRED')
      if (request.method !== 'GET') throw new UserDirectoryError(405, 'METHOD_NOT_ALLOWED')
      const version = request.headers['x-orgmaster-contract']
      const nextVersion = version === 'orgmaster.users.v2'
      const requested = url.searchParams.get('applicationId')
      if ((version !== undefined && !nextVersion && version !== 'orgmaster.users.v1') || (nextVersion && requested === 'projed')) {
        throw new UserDirectoryError(400, 'USER_DIRECTORY_REQUEST_INVALID')
      }
      const applicationId = nextVersion && requested === 'projet' ? 'projed' : requested
      if ([...url.searchParams.keys()].some(key => key !== 'applicationId')
        || url.searchParams.getAll('applicationId').length > 1
        || (applicationId !== null && !USER_SYSTEMS.some(app => app.id === applicationId))) throw new UserDirectoryError(400, 'USER_DIRECTORY_REQUEST_INVALID')
      if (!service) throw new UserDirectoryError(503, 'USER_DIRECTORY_UNAVAILABLE')
      const snapshot = await service.read(actor, applicationId === null ? undefined : applicationId as UserSystemId)
      return nextVersion ? projetDirectory(snapshot) : snapshot
    }
    const send = (status: number, value: unknown) => {
      response.statusCode = status; response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.setHeader('Cache-Control', 'private, no-store'); response.end(JSON.stringify(value))
    }
    void run().then(value => send(200, value)).catch(error => {
      request.resume()
      const known = error instanceof UserDirectoryError
      send(known ? error.status : 503, { code: known ? error.code : 'USER_DIRECTORY_UNAVAILABLE' })
    })
  }
}
export function usersApiPlugin(runtime: () => { users?: ReturnType<typeof createUsersService> }): Plugin {
  const configure = (server: { middlewares: { use: (middleware: Connect.NextHandleFunction) => unknown } }) => { server.middlewares.use(createUsersMiddleware(runtime().users)) }
  return { name: 'orgmaster-users-api', configureServer: configure, configurePreviewServer: configure }
}
