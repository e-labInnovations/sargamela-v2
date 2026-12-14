import type {
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
  CollectionBeforeValidateHook,
} from 'payload'
import { APIError } from 'payload'

// Hardcoded protected users that cannot be deleted or demoted
const HARDCODED_PROTECTED_USERS = ['ashad@elabins.com']

// Get additional protected users from environment variable (comma-separated)
// Example: PROTECTED_USERS=admin@example.com,superadmin@example.com
const envProtectedUsers = process.env.PROTECTED_USERS
  ? process.env.PROTECTED_USERS.split(',').map((email) => email.trim())
  : []

// Combine hardcoded and environment variable protected users
export const PROTECTED_USERS = [...HARDCODED_PROTECTED_USERS, ...envProtectedUsers]

export const isProtectedEmail = (email: string | null | undefined): boolean =>
  Boolean(email) && PROTECTED_USERS.includes(email as string)

/** The first user created on an empty users collection becomes a super admin. */
export const setFirstUserSuperAdmin: CollectionBeforeValidateHook = async ({
  data,
  operation,
  req,
}) => {
  if (operation !== 'create' || !data) return data
  const { totalDocs } = await req.payload.count({ collection: 'users', req })
  if (totalDocs === 0) data.role = 'super-admin'
  return data
}

const countSuperAdmins = async (req: Parameters<CollectionBeforeDeleteHook>[0]['req']) => {
  const { totalDocs } = await req.payload.count({
    collection: 'users',
    where: { role: { equals: 'super-admin' } },
    req,
  })
  return totalDocs
}

/** Protected users and the last super admin can never be demoted. */
export const guardSuperAdmins: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update') return data
  if (originalDoc?.role !== 'super-admin' || data?.role === undefined || data.role === 'super-admin') return data

  if (isProtectedEmail(originalDoc.email)) {
    throw new APIError(`Cannot demote protected user: ${originalDoc.email}.`, 403)
  }
  if ((await countSuperAdmins(req)) <= 1) {
    throw new APIError('Cannot demote the last super admin.', 403)
  }
  return data
}

/**
 * beforeDelete hook to prevent deletion of protected system administrator accounts
 * and of the last super admin.
 *
 * Protected users are defined in:
 * 1. HARDCODED_PROTECTED_USERS array (always protected)
 * 2. PROTECTED_USERS environment variable (comma-separated emails)
 *
 * @throws {APIError} 403 Forbidden if attempting to delete a protected user
 */
export const preventProtectedUserDeletion: CollectionBeforeDeleteHook = async ({ req, id }) => {
  // Fetch the user being deleted
  const userToDelete = await req.payload.findByID({
    collection: 'users',
    id,
    depth: 0,
    req,
  })

  // Check if the user is protected
  if (isProtectedEmail(userToDelete?.email)) {
    throw new APIError(
      `Cannot delete protected user: ${userToDelete.email}. This account is required for system administration.`,
      403,
    )
  }

  if (userToDelete?.role === 'super-admin' && (await countSuperAdmins(req)) <= 1) {
    throw new APIError('Cannot delete the last super admin.', 403)
  }
}
