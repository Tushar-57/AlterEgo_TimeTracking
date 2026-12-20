import { useEffect, useMemo, useState } from 'react';
import {
  FolderKanban,
  Pencil,
  Plus,
  Search,
  Lock,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button, EmptyState, PageHeader } from '../ui';
import { toast } from '../../hooks/use-toast';
import { authHeaders as buildAuthHeaders, readErrorMessage } from '../../lib/http';

type Project = {
  id: number;
  name: string;
  color: string;
  client: string;
  /** Serialized from Project.isDefault(); the fallback for untagged time. */
  default?: boolean;
};

const isDefaultProject = (project: Project) => project.default === true || project.name === 'No Project';

type ProjectFormState = {
  name: string;
  color: string;
  client: string;
};

const DEFAULT_COLOR = '#4f46e5';
const PROJECT_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#334155'];

const initialFormState: ProjectFormState = {
  name: '',
  color: DEFAULT_COLOR,
  client: '',
};

const ProjectPage = () => {
  const { isAuthenticated, token } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [formState, setFormState] = useState<ProjectFormState>(initialFormState);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [clientFilter, setClientFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const authHeaders = () => buildAuthHeaders(token);

  const fetchProjects = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/projects/userProjects', {
        headers: authHeaders(),
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to fetch projects');
      }

      const data: Project[] = await response.json();
      setProjects(data);
    } catch (error) {
      console.error('Error fetching projects:', error);
      toast({ variant: 'destructive', title: "Couldn't load your projects", description: 'Refresh the page to try again.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      void fetchProjects();
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (editingProject) {
      setFormState({
        name: editingProject.name,
        color: editingProject.color || DEFAULT_COLOR,
        client: editingProject.client || '',
      });
    } else {
      setFormState(initialFormState);
    }
  }, [editingProject]);

  const clientOptions = useMemo(() => {
    return Array.from(new Set(projects.map((project) => project.client.trim()).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return projects.filter((project) => {
      const matchesQuery =
        normalizedQuery.length === 0 ||
        project.name.toLowerCase().includes(normalizedQuery) ||
        project.client.toLowerCase().includes(normalizedQuery);

      const matchesClient = clientFilter === 'all' || project.client === clientFilter;

      return matchesQuery && matchesClient;
    });
  }, [clientFilter, projects, searchQuery]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const trimmedName = formState.name.trim();
    if (!trimmedName) {
      return;
    }

    setSaving(true);
    try {
      const isEditing = editingProject !== null;
      const response = await fetch(isEditing ? `/api/projects/${editingProject.id}` : '/api/projects', {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        credentials: 'include',
        body: JSON.stringify({
          name: trimmedName,
          color: formState.color,
          client: formState.client.trim(),
        }),
      });

      if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Couldn't save the project. Try again."));
      }

      await fetchProjects();
      setEditingProject(null);
      setFormState(initialFormState);
    } catch (error) {
      console.error('Error saving project:', error);
      toast({
        variant: 'destructive',
        title: "Project not saved",
        description: error instanceof Error ? error.message : "Couldn't save the project. Try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const deleteProject = async (id: number) => {
    if (!window.confirm('Delete this project? Time already logged to it moves to No Project.')) {
      return;
    }

    try {
      const response = await fetch(`/api/projects/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error(await readErrorMessage(response, "Couldn't delete the project. Try again."));
      }

      await fetchProjects();
      if (editingProject?.id === id) {
        setEditingProject(null);
      }
    } catch (error) {
      console.error('Error deleting project:', error);
      toast({
        variant: 'destructive',
        title: 'Project not deleted',
        description: error instanceof Error ? error.message : "Couldn't delete the project. Try again.",
      });
    }
  };

  return (
    <div className="min-h-full bg-background px-4 py-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          icon={FolderKanban}
          title="Projects"
          description={
            projects.length === 0
              ? 'Group your time by project and client.'
              : `${projects.length} project${projects.length === 1 ? '' : 's'} · ${clientOptions.length} client${clientOptions.length === 1 ? '' : 's'}`
          }
        />


        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-semibold text-foreground">{editingProject ? 'Edit project' : 'Create project'}</h2>
            {editingProject && (
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <X className="h-4 w-4" />
                Cancel editing
              </button>
            )}
          </div>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span className="font-medium text-foreground">Project name</span>
                <input
                  value={formState.name}
                  onChange={(event) => setFormState((prev) => ({ ...prev, name: event.target.value }))}
                  required
                  placeholder="Launch prep sprint"
                  className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-sm">
                <span className="font-medium text-foreground">Client</span>
                <input
                  value={formState.client}
                  onChange={(event) => setFormState((prev) => ({ ...prev, client: event.target.value }))}
                  placeholder="Acme Labs"
                  className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 text-sm">
                <span className="font-medium text-foreground">Custom color</span>
                <input
                  type="color"
                  value={formState.color}
                  onChange={(event) => setFormState((prev) => ({ ...prev, color: event.target.value }))}
                  className="h-11 w-full cursor-pointer rounded-xl border border-input bg-background p-1"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {PROJECT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Select color ${color}`}
                  onClick={() => setFormState((prev) => ({ ...prev, color }))}
                  className={`h-7 w-7 rounded-full border-2 sm:h-8 sm:w-8 transition ${
                    formState.color.toLowerCase() === color.toLowerCase()
                      ? 'scale-110 border-ring'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>

            <Button type="submit" disabled={saving} className="gap-2">
              {editingProject ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {saving ? 'Saving...' : editingProject ? 'Update project' : 'Create project'}
            </Button>
          </form>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <label className="relative text-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search by project or client"
                className="w-full rounded-xl border border-input bg-background py-2.5 pl-10 pr-3 text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>

            <select
              value={clientFilter}
              onChange={(event) => setClientFilter(event.target.value)}
              className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All clients</option>
              {clientOptions.map((client) => (
                <option key={client} value={client}>
                  {client}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-10">
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            </div>
          ) : filteredProjects.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title={projects.length === 0 ? 'No projects yet' : 'No projects match'}
              description={
                projects.length === 0
                  ? 'Create one above, then pick it when you start the timer.'
                  : 'Try a different search or client.'
              }
            />
          ) : (
            <>
              <div className="hidden overflow-hidden rounded-xl border border-border md:block">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">Project</th>
                      <th className="px-4 py-3 font-medium">Client</th>
                      <th className="px-4 py-3 font-medium">Color</th>
                      <th className="px-4 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProjects.map((project) => (
                      <tr key={project.id} className="border-t border-border">
                        <td className="px-4 py-3 font-medium text-foreground">{project.name}</td>
                        <td className="px-4 py-3 text-muted-foreground">{project.client || '-'}</td>
                        <td className="px-4 py-3">
                          <div
                            className="h-6 w-6 rounded-full border border-border"
                            style={{ backgroundColor: project.color || DEFAULT_COLOR }}
                          />
                        </td>
                        <td className="px-4 py-3">
                          {isDefaultProject(project) ? (
                            <span
                              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                              title="Untagged time lands here, so it can't be changed."
                            >
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                              Default
                            </span>
                          ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingProject(project)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                              aria-label={`Edit project ${project.name}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteProject(project.id)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-destructive/30 text-destructive transition-colors hover:bg-destructive/10"
                              aria-label={`Delete project ${project.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 md:hidden">
                {filteredProjects.map((project) => (
                  <article key={project.id} className="rounded-xl border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-foreground">{project.name}</h3>
                        <p className="text-sm text-muted-foreground">{project.client || 'No client assigned'}</p>
                      </div>
                      <div
                        className="h-7 w-7 rounded-full border border-border"
                        style={{ backgroundColor: project.color || DEFAULT_COLOR }}
                      />
                    </div>
                    {isDefaultProject(project) ? (
                      <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        Default. Untagged time lands here.
                      </p>
                    ) : (
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingProject(project)}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                      >
                        <Pencil className="h-4 w-4" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteProject(project.id)}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-sm text-destructive transition-colors hover:bg-destructive/10"
                      >
                        <Trash2 className="h-4 w-4" />
                        Delete
                      </button>
                    </div>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default ProjectPage;
