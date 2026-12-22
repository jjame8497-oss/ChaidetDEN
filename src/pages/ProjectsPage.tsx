import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { getSupabaseClient } from '../lib/supabase';
import { formatShortDate, getErrorMessage } from '../lib/format';
import { ConfirmModal } from '../components/ConfirmModal';
import type { Project } from '../types/database';

const BUSINESS_TYPES = [
  { value: 'coffee_shop', label: 'Coffee Shop' },
  { value: 'beverage_bar', label: 'Beverage Bar' },
  { value: 'bakery_cafe', label: 'Bakery & Café' },
  { value: 'roastery', label: 'Roastery' },
  { value: 'popup_kiosk', label: 'Pop-Up Kiosk' },
];

export function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState('coffee_shop');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { data, error: fetchError } = await supabase
        .from('projects')
        .select('*')
        .order('created_at', { ascending: false });
      if (fetchError) throw fetchError;
      setProjects((data ?? []) as Project[]);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setBusinessType('coffee_shop');
    setDescription('');
    setIsActive(true);
    setFormOpen(true);
    setNotice(null);
  };

  const openEdit = (project: Project) => {
    setEditing(project);
    setName(project.name);
    setBusinessType(project.business_type);
    setDescription(project.description ?? '');
    setIsActive(project.is_active);
    setFormOpen(true);
    setNotice(null);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = getSupabaseClient();
      const payload = {
        name: name.trim(),
        business_type: businessType,
        description: description.trim() || null,
        is_active: isActive,
      };

      if (editing) {
        const { error: updateErr } = await supabase
          .from('projects')
          .update(payload)
          .eq('id', editing.id);
        if (updateErr) throw updateErr;
        setNotice(`Updated "${payload.name}".`);
      } else {
        const { error: insertErr } = await supabase
          .from('projects')
          .insert(payload);
        if (insertErr) throw insertErr;
        setNotice(`Created "${payload.name}".`);
      }

      setFormOpen(false);
      await loadProjects();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (project: Project) => {
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { error: updateErr } = await supabase
        .from('projects')
        .update({ is_active: !project.is_active })
        .eq('id', project.id);
      if (updateErr) throw updateErr;
      await loadProjects();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { error: delErr } = await supabase
        .from('projects')
        .delete()
        .eq('id', deleteTarget.id);
      if (delErr) throw delErr;
      setNotice(`Deleted "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadProjects();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const typeLabel = (value: string) =>
    BUSINESS_TYPES.find((t) => t.value === value)?.label ?? value.replaceAll('_', ' ');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A]">
            Projects
          </h1>
          <p className="text-sm text-[#5C646E] mt-1">
            Register and manage coffee shop locations or ordering channels.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>New Project</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-[#E8F0ED] border border-[#BFD3CB] px-4 py-3 text-sm text-[#143C30]">
          {notice}
        </div>
      )}

      {formOpen && (
        <section className="bg-white border border-[#E2E5E9] p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-base font-semibold text-[#14171A]">
              {editing ? 'Edit Project' : 'Register Business Project'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1 text-[#5C646E] hover:text-[#14171A] cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="project-name" className="block text-xs font-medium text-[#14171A] mb-1.5">
                Project Name
              </label>
              <input
                id="project-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Le Verre Inachevé — Flagship Café"
                className="w-full h-10 px-3 text-sm border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="project-type" className="block text-xs font-medium text-[#14171A] mb-1.5">
                Business Type
              </label>
              <select
                id="project-type"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-[#CFD5DC] bg-white focus:border-[#1B4D3E] focus:outline-none"
              >
                {BUSINESS_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="project-desc" className="block text-xs font-medium text-[#14171A] mb-1.5">
                Description
              </label>
              <textarea
                id="project-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief summary of the location or ordering channel."
                className="w-full px-3 py-2 text-sm border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 flex items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-[#14171A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 accent-[#1B4D3E]"
                />
                <span>Active project</span>
              </label>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-[#14171A] border border-[#E2E5E9] hover:bg-[#F0F2F4] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Project'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <section className="bg-white border border-[#E2E5E9]">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-12 bg-[#F0F2F4] animate-pulse" />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-[#14171A] mb-1">
              No projects registered
            </p>
            <p className="text-xs text-[#5C646E] mb-4">
              Create your first café project to organize menu items.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E5E9] text-xs font-medium text-[#5C646E]">
                  <th className="py-3 px-5 whitespace-nowrap">Name</th>
                  <th className="py-3 px-5 whitespace-nowrap">Business Type</th>
                  <th className="py-3 px-5 whitespace-nowrap">Status</th>
                  <th className="py-3 px-5 whitespace-nowrap">Created</th>
                  <th className="py-3 px-5 whitespace-nowrap text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E9] text-sm">
                {projects.map((project) => (
                  <tr key={project.id} className="hover:bg-[#F6F7F8] transition-colors">
                    <td className="py-3.5 px-5">
                      <p className="font-medium text-[#14171A]">{project.name}</p>
                      {project.description && (
                        <p className="text-xs text-[#5C646E] mt-0.5 max-w-md truncate">
                          {project.description}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-[#5C646E] whitespace-nowrap">
                      {typeLabel(project.business_type)}
                    </td>
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void toggleActive(project)}
                        className={`text-xs font-medium cursor-pointer hover:underline ${
                          project.is_active ? 'text-emerald-800' : 'text-[#5C646E]'
                        }`}
                      >
                        {project.is_active ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td className="py-3.5 px-5 text-xs text-[#5C646E] tabular-nums whitespace-nowrap">
                      {formatShortDate(project.created_at)}
                    </td>
                    <td className="py-3.5 px-5 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(project)}
                          className="p-1.5 text-[#5C646E] hover:text-[#14171A] cursor-pointer"
                          aria-label={`Edit ${project.name}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(project)}
                          className="p-1.5 text-[#5C646E] hover:text-red-800 cursor-pointer"
                          aria-label={`Delete ${project.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete project?"
        description={`Products linked to "${deleteTarget?.name ?? ''}" will remain in your catalog with their project unset.`}
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
