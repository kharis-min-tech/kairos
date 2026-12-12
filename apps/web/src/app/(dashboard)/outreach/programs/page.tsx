'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useOutreachStore } from '@/stores/outreach-store';
import { useApi } from '@/hooks/useApi';
import { useCapabilities } from '@/hooks/use-capabilities';
import { Button, Input, Badge, Pagination, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@kairos/ui';
import { Plus, Search, UserPlus, CheckCircle2, Users } from 'lucide-react';
import { useAuthStore } from '@/lib/auth-store';
import { useToast } from '@/hooks/use-toast';
import { formatShortDate } from '@kairos/core';

type ProgramTab = 'active' | 'completed';

export default function OutreachProgramsPage() {
  const caps = useCapabilities();
  const router = useRouter();
  const api = useApi();
  const { toast } = useToast();
  const { activeRole, user } = useAuthStore();
  const {
    programs,
    filters,
    pagination,
    summary,
    loading,
    error,
    fetchPrograms,
    setFilters,
    setPage,
  } = useOutreachStore();

  const [registering, setRegistering] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProgramTab>('active');

  const canCreateProgram = (caps.has('branch:write') || caps.has('fellowship:write') || caps.has('department:write'));
  const isMember = activeRole === 'member';
  // Everyone who can see a programme can sign up for it. Whoever calls the
  // evangelism goes out on it too, so there is nobody to exclude.
  const canRegister = true;

  /**
   * Seed the tab's filter before anything is fetched.
   *
   * There were two effects here: one firing a bare `fetchPrograms` on mount
   * and one firing on every filter or page change, so the first load always
   * made two requests. With the tab server-side the bare one is also wrong —
   * it asks for both tabs' programmes and the page labels them Active — so it
   * is replaced by seeding the filter and letting the fetch below run once.
   */
  useEffect(() => {
    setFilters({ isCompleted: false });
  }, [setFilters]);

  // Fetch programs when filters or page changes. Waits for the seed above:
  // until the tab's filter is set there is no request worth making.
  useEffect(() => {
    if (api && filters.isCompleted !== undefined) {
      fetchPrograms(api);
    }
  }, [api, filters, pagination.page]);

  // Refresh programs when page comes into focus (e.g., after navigating back)
  useEffect(() => {
    const handleFocus = () => {
      if (api) {
        fetchPrograms(api);
      }
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [api, fetchPrograms]);

  const handleSearch = (value: string) => {
    setFilters({ search: value });
  };

  /**
   * The tab is a server filter now, not a client one.
   *
   * It used to fetch one page of twenty and `.filter()` it into two tabs, so
   * the Past tab showed whichever completed programmes happened to land in
   * the first twenty by date and claimed that was all of them. `setFilters`
   * resets the page in the store, so there is no separate `setPage(1)`.
   *
   * This could not be done until the server's `isCompleted` filter worked:
   * `z.coerce.boolean()` read the string 'false' as `true`, so asking for the
   * active programmes returned the completed ones.
   */
  const handleTabChange = (tab: ProgramTab) => {
    setActiveTab(tab);
    setFilters({ isCompleted: tab === 'completed' });
  };

  const handleCreateProgram = () => {
    router.push('/outreach/programs/new');
  };

  const handleViewProgram = (id: string, scrollTo?: string) => {
    if (scrollTo) {
      router.push(`/outreach/programs/${id}?scrollTo=${scrollTo}`);
    } else {
      router.push(`/outreach/programs/${id}`);
    }
  };

  const handleQuickRegister = async (e: React.MouseEvent, programId: string) => {
    e.stopPropagation();
    
    if (!api || !user?.id) return;

    setRegistering(programId);
    try {
      await api.outreach.programs.registerWorker(programId, {
        memberId: user.id,
      });

      toast({
        title: 'Registration successful',
        description: 'You have been registered for this outreach program',
      });

      // Refresh programs list to update registration status
      await fetchPrograms(api);
    } catch (error: unknown) {
      toast({
        title: 'Registration failed',
        description: error instanceof Error ? error.message : 'An error occurred',
        variant: 'destructive',
      });
    } finally {
      setRegistering(null);
    }
  };

  // The server has already filtered to the active tab, so the page is the
  // list. The client-side pass that used to be here is gone with the reason
  // on `handleTabChange`.
  const filteredPrograms = programs;

  // Across everything visible, from the server, not a count of this page.
  const activeCount = summary.active;
  const completedCount = summary.completed;

  return (
    <div className="container mx-auto py-6 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Outreach Programs</h1>
          <p className="text-muted-foreground">Manage evangelism programs and activities</p>
        </div>
        {canCreateProgram && (
          <Button onClick={handleCreateProgram}>
            <Plus className="mr-2 h-4 w-4" />
            Create Program
          </Button>
        )}
      </div>

      {/* Tabs */}
      <div className="bg-muted rounded-lg p-1 inline-flex gap-1">
        <button
          onClick={() => handleTabChange('active')}
          className={`px-4 py-2 font-medium transition-colors rounded-lg flex items-center gap-2 ${
            activeTab === 'active'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Active Programs
          <Badge variant={activeTab === 'active' ? 'default' : 'secondary'} className="ml-1">
            {activeCount}
          </Badge>
        </button>
        <button
          onClick={() => handleTabChange('completed')}
          className={`px-4 py-2 font-medium transition-colors rounded-lg flex items-center gap-2 ${
            activeTab === 'completed'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Past Programs
          <Badge variant={activeTab === 'completed' ? 'default' : 'secondary'} className="ml-1">
            {completedCount}
          </Badge>
        </button>
      </div>

      <div className="flex gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search programs..."
            value={filters.search || ''}
            onChange={(e) => handleSearch(e.target.value)}
            className="pl-10"
          />
        </div>
      </div>

      {error && (
        <div className="bg-destructive/10 text-destructive px-4 py-3 rounded-lg">
          {error}
        </div>
      )}

      <div className="rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Program Name</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Coordinator</TableHead>
              {!isMember && <TableHead>Souls Reached</TableHead>}
              {!isMember && <TableHead>Registered</TableHead>}
              <TableHead>Status</TableHead>
              {canRegister && <TableHead>Registration</TableHead>}
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && filteredPrograms.length === 0 ? (
              <>
                {Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i} aria-busy="true">
                    <TableCell colSpan={canRegister ? 8 : 7} className="py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-4 w-1/4 animate-pulse rounded bg-muted/60" />
                        <div className="h-4 w-1/6 animate-pulse rounded bg-muted/40" />
                        <div className="h-4 w-1/5 animate-pulse rounded bg-muted/40" />
                        <div className="ml-auto h-7 w-16 animate-pulse rounded bg-muted/40" />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </>
            ) : filteredPrograms.length === 0 ? (
              <TableRow>
                <TableCell colSpan={canRegister ? 8 : 7} className="text-center py-8">
                  {activeTab === 'active' 
                    ? 'No active programs currently.' 
                    : 'No past programs found.'}
                </TableCell>
              </TableRow>
            ) : (
              filteredPrograms.map((program) => {
                // Anyone who can see a programme can register for it, the
                // person who created it included (the user's decision,
                // 11/12/2026). The old rule let a leader register only if an
                // admin created the programme and no member was named as
                // coordinator, decided via a `creatorRole` the server no
                // longer sends: it was derived from a `leader`/`pastor` role
                // value that stopped existing, so in practice it only ever
                // restricted platform admins.
                const userCreatedProgram = program.createdBy && program.createdBy === user?.id;
                const canRegisterForProgram = true;

                return (
                <TableRow
                  key={program.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => handleViewProgram(program.id)}
                >
                  <TableCell className="font-medium">{program.programName}</TableCell>
                  <TableCell>
                    {formatShortDate(program.programDate)}
                  </TableCell>
                  <TableCell>{program.location}</TableCell>
                  <TableCell>{program.coordinatorName || 'Not assigned'}</TableCell>
                  {!isMember && <TableCell>{program.totalSoulsReached}</TableCell>}
                  {!isMember && (
                    <TableCell>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleViewProgram(program.id, 'participants');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-muted font-semibold text-sm transition-colors"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {program.participantCount || 0} / {program.totalMembers || 0}
                      </button>
                    </TableCell>
                  )}
                  <TableCell>
                    {program.isCompleted ? (
                      <Badge variant="secondary">Completed</Badge>
                    ) : (
                      <Badge variant="default">Active</Badge>
                    )}
                  </TableCell>
                  {canRegister && (
                    <TableCell>
                      {/* Show registration status */}
                      {program.isRegistered ? (
                        <Badge variant="default" className="bg-emerald-600">
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                          Registered
                        </Badge>
                      ) : userCreatedProgram ? (
                        <span className="text-xs text-muted-foreground">You created this</span>
                      ) : program.createdByName ? (
                        <span className="text-xs text-muted-foreground">Created by {program.createdByName}</span>
                      ) : (
                        <Badge variant="outline">Not Registered</Badge>
                      )}
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex gap-2 items-center">
                      {/* Show register button if user can register and hasn't registered yet and program is active */}
                      {canRegisterForProgram && !program.isRegistered && !program.isCompleted && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => handleQuickRegister(e, program.id)}
                          disabled={registering === program.id}
                        >
                          <UserPlus className="mr-1 h-3 w-3" />
                          {registering === program.id ? 'Registering...' : 'Register'}
                        </Button>
                      )}
                      
                      {/* Show creator name for admin: Always show who created it */}
                      {activeRole === 'admin' && program.createdByName && !program.isRegistered && (
                        <span className="text-xs text-muted-foreground">
                          Created by {program.createdByName}
                        </span>
                      )}
                      
                      {/* Show "Registration closed" for completed programs */}
                      {program.isCompleted && !program.isRegistered && (
                        <span className="text-xs text-muted-foreground">
                          Registration closed
                        </span>
                      )}
                      
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleViewProgram(program.id);
                        }}
                      >
                        View
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Pagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        total={pagination.total}
        limit={pagination.limit}
        shown={filteredPrograms.length}
        onPageChange={setPage}
        noun={activeTab === 'completed' ? 'past programmes' : 'active programmes'}
        disabled={loading}
      />
    </div>
  );
}
