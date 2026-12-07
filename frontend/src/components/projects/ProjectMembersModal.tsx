import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, Trash2, UserPlus } from 'lucide-react';
import { projectsApi, usersApi } from '../../api/client';
import { useUIStore } from '../../store/ui.store';
import { getErrorMessage } from '../../lib/api';
import { Modal } from '../ui/Modal';
import { Avatar } from '../ui/Avatar';
import { AppDropdown, AssigneePopup } from '../ui/Popups';
import type { ProjectDetail, ProjectMemberRole } from '../../types';

interface ProjectMembersModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectDetail;
}

const MEMBER_ROLE_OPTIONS = [
  { value: 'MEMBER' as ProjectMemberRole, label: 'Member' },
  { value: 'OWNER' as ProjectMemberRole, label: 'Owner' },
];

export function ProjectMembersModal({ open, onClose, project }: ProjectMembersModalProps) {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: usersApi.list,
    enabled: open && project.permissions.canManageMembers,
  });

  const [userIdToAdd, setUserIdToAdd] = useState<number | null>(null);
  const [roleToAdd, setRoleToAdd] = useState<ProjectMemberRole>('MEMBER');

  const existingIds = new Set(project.members.map((m) => m.userId));
  const availableUsers = users.filter((u) => u.isActive && !existingIds.has(u.id));

  const syncProject = () => {
    void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
  };

  const addMutation = useMutation({
    mutationFn: () => projectsApi.addMember(project.id, userIdToAdd!, roleToAdd),
    onSuccess: () => {
      setUserIdToAdd(null);
      syncProject();
      pushToast('success', 'Member added to project');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to add member')),
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: ProjectMemberRole }) =>
      projectsApi.updateMemberRole(project.id, userId, role),
    onSuccess: () => {
      syncProject();
      pushToast('success', 'Member role updated');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update role')),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: number) => projectsApi.removeMember(project.id, userId),
    onSuccess: () => {
      syncProject();
      pushToast('success', 'Member removed from project');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to remove member')),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Project Members — ${project.name}`}
      subtitle="Only members listed here (and Admins) can access this private project space."
      size="md"
    >
      <div className="space-y-4">
        {project.permissions.canManageMembers && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <AssigneePopup
              size="sm"
              users={availableUsers}
              value={userIdToAdd}
              onChange={setUserIdToAdd}
              placeholder="Select a user to invite..."
              className="min-w-[180px] flex-1"
            />
            <AppDropdown
              size="sm"
              value={roleToAdd}
              options={MEMBER_ROLE_OPTIONS}
              onChange={setRoleToAdd}
              className="w-28"
            />
            <button
              type="button"
              disabled={!userIdToAdd || addMutation.isPending}
              onClick={() => addMutation.mutate()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
        )}

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
          {project.members.map((member) => {
            const isCreator = member.userId === project.createdById;
            return (
              <div key={member.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar
                    name={member.user.name}
                    color={member.user.avatarColor}
                    avatarUrl={member.user.avatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {member.user.name}
                      </p>
                      {isCreator && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          <Crown className="h-2.5 w-2.5" />
                          Creator
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-slate-500">
                      {[member.user.department, member.user.designation].filter(Boolean).join(' · ') || member.user.email}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {project.permissions.canManageMembers && !isCreator ? (
                    <>
                      <AppDropdown
                        size="sm"
                        value={member.role}
                        options={MEMBER_ROLE_OPTIONS}
                        onChange={(role) => updateRoleMutation.mutate({ userId: member.userId, role })}
                        className="w-24"
                      />
                      <button
                        type="button"
                        onClick={() => removeMutation.mutate(member.userId)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        title="Remove member"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {member.role}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
