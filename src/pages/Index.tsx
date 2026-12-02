import { useState, useEffect, useRef } from "react";
import { TokenInput } from "@/components/TokenInput";
import { Landing } from "@/components/Landing";
import { PRCounter } from "@/components/PRCounter";
import { PRCreatorCards } from "@/components/PRCreatorCards";
import { PRLeaderboard } from "@/components/PRLeaderboard";
import { PRHeatmap } from "@/components/PRHeatmap";
import { ContributorPRsDialog } from "@/components/ContributorPRsDialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { LogOut, Play, RefreshCw, Volume2 } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { ThemeSelector } from "@/components/ThemeSelector";
import { MonthSelector } from "@/components/MonthSelector";
import {
  MonthSelection,
  formatMonthLabel,
  getCurrentMonth,
  getMonthKey,
  isCurrentMonth,
} from "@/lib/month";
const CHRISTMAS_SOUND_URL = "/christmas-jingle-bells.mp3";

interface PullRequest {
  id: number;
  title: string;
  html_url: string;
  created_at: string;
  state?: string;
  pull_request?: { merged_at?: string | null };
  user: {
    login: string;
    avatar_url: string;
  };
}

interface PRCreator {
  login: string;
  avatar_url: string;
  count: number;
  unresolvedComments: number;
}

interface LeaderboardEntry {
  login: string;
  avatar_url: string;
  prCount: number;
}

interface HeatmapData {
  week: number;
  days: { dayOfWeek: number; count: number; date: string }[];
}

// GitHub's Search API only returns the first 1000 results of any query.
// To fetch more, recursively split the date range in halves until each
// sub-range has <= 1000 matches, then page through each one.
const SEARCH_RESULT_CAP = 1000;
const SEARCH_PAGE_SIZE = 100;

const toSearchDate = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

const toLocalDateKey = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const buildMonthlyStats = (
  allPRs: PullRequest[],
  { year, month }: MonthSelection
) => {
  // Count PRs by creator
  const creatorsMap = new Map<string, LeaderboardEntry>();
  allPRs.forEach((pr: PullRequest) => {
    const login = pr.user.login;
    if (creatorsMap.has(login)) {
      creatorsMap.get(login)!.prCount++;
    } else {
      creatorsMap.set(login, {
        login,
        avatar_url: pr.user.avatar_url,
        prCount: 1,
      });
    }
  });

  // Sort by PR count
  const sortedLeaderboard = Array.from(creatorsMap.values()).sort(
    (a, b) => b.prCount - a.prCount
  );

  // Show everyone: top list descending, least busy list ascending
  const topEntries = sortedLeaderboard;
  const bottomEntries =
    sortedLeaderboard.length > 1 ? [...sortedLeaderboard].reverse() : [];

  // Calculate heatmap data for the selected month
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0);

  const prCountByDate = new Map<string, number>();
  allPRs.forEach((pr: PullRequest) => {
    const createdAt = new Date(pr.created_at);
    const dateKey = toLocalDateKey(createdAt);
    prCountByDate.set(dateKey, (prCountByDate.get(dateKey) || 0) + 1);
  });

  // Build heatmap data structure (weeks x days)
  const rawWeeks: { dayOfWeek: number; count: number; date: string }[][] = [];
  const currentDate = new Date(monthStart);
  let currentDays: { dayOfWeek: number; count: number; date: string }[] = [];

  // Fill in empty days before the first day of month
  const firstDayOfWeek = monthStart.getDay();
  for (let i = 0; i < firstDayOfWeek; i++) {
    currentDays.push({ dayOfWeek: i, count: 0, date: "" });
  }

  while (currentDate <= monthEnd) {
    const dayOfWeek = currentDate.getDay();
    const dateKey = toLocalDateKey(currentDate);
    const count = prCountByDate.get(dateKey) || 0;

    currentDays.push({
      dayOfWeek,
      count,
      date: dateKey,
    });

    if (dayOfWeek === 6 && currentDays.length === 7) {
      rawWeeks.push(currentDays);
      currentDays = [];
    }

    currentDate.setDate(currentDate.getDate() + 1);
  }

  if (currentDays.length > 0) {
    while (currentDays.length < 7) {
      currentDays.push({
        dayOfWeek: currentDays.length,
        count: 0,
        date: "",
      });
    }
    rawWeeks.push(currentDays);
  }

  // Keep only weeks that contain at least one weekday (Mon-Fri) inside this month
  const heatmap: HeatmapData[] = rawWeeks
    .filter((days) =>
      days.some((d) => d.dayOfWeek >= 1 && d.dayOfWeek <= 5 && d.date !== "")
    )
    .map((days, idx) => ({ week: idx + 1, days }));

  return { topEntries, bottomEntries, heatmap };
};

const searchPRsCreatedBetween = async (
  githubToken: string,
  login: string,
  start: Date,
  end: Date,
  signal?: AbortSignal
): Promise<PullRequest[]> => {
  const query = `type:pr user:${login} created:${toSearchDate(start)}..${toSearchDate(end)}`;
  const fetchPage = async (page: number) => {
    const response = await fetch(
      `https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=${SEARCH_PAGE_SIZE}&page=${page}`,
      {
        headers: {
          Authorization: `token ${githubToken}`,
          Accept: "application/vnd.github.v3+json",
        },
        signal,
      }
    );
    if (!response.ok) {
      throw new Error(`GitHub search failed (${response.status})`);
    }
    return (await response.json()) as { total_count: number; items: PullRequest[] };
  };

  const first = await fetchPage(1);
  const rangeMs = end.getTime() - start.getTime();

  // Too many results for one query: split the range in two (both bounds are inclusive).
  if (first.total_count > SEARCH_RESULT_CAP && rangeMs > 1000) {
    const mid = new Date(start.getTime() + Math.floor(rangeMs / 2000) * 1000);
    const left = await searchPRsCreatedBetween(githubToken, login, start, mid, signal);
    const right = await searchPRsCreatedBetween(
      githubToken,
      login,
      new Date(mid.getTime() + 1000),
      end,
      signal
    );
    return [...left, ...right];
  }

  const items = [...first.items];
  const total = Math.min(first.total_count, SEARCH_RESULT_CAP);
  let page = 2;
  while (items.length < total && (page - 1) * SEARCH_PAGE_SIZE < SEARCH_RESULT_CAP) {
    const data = await fetchPage(page);
    if (data.items.length === 0) break;
    items.push(...data.items);
    page++;
  }
  return items;
};

const Index = () => {
  const { theme } = useTheme();
  const [token, setToken] = useState<string>("");
  const [prCount, setPrCount] = useState<number | null>(null);
  const [prCreators, setPrCreators] = useState<PRCreator[]>([]);
  const [topLeaderboard, setTopLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [bottomLeaderboard, setBottomLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [heatmapData, setHeatmapData] = useState<HeatmapData[]>([]);
  const [monthlyPRs, setMonthlyPRs] = useState<PullRequest[]>([]);
  const [openPRs, setOpenPRs] = useState<PullRequest[]>([]);
  const [selectedContributor, setSelectedContributor] =
    useState<LeaderboardEntry | null>(null);
  const [selectedCreator, setSelectedCreator] = useState<PRCreator | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<MonthSelection>(getCurrentMonth);
  const [isLoading, setIsLoading] = useState(false);
  const [isMonthlyLoading, setIsMonthlyLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const previousPrCountRef = useRef<number | null>(null);
  const monthlyCacheRef = useRef<Map<string, PullRequest[]>>(new Map());
  const monthlyAbortRef = useRef<AbortController | null>(null);
  const userLoginRef = useRef<string | null>(null);

  // Load token from localStorage on mount
  useEffect(() => {
    const savedToken = localStorage.getItem("github_token");
    if (savedToken) {
      setToken(savedToken);
      fetchPRs(savedToken, false);
      fetchMonthlyLeaderboard(savedToken, getCurrentMonth());
    }
    return () => {
      monthlyAbortRef.current?.abort();
    };
  }, []);

  const playBeep = (force = false) => {
    if (!soundEnabled && !force) return;
    
    if (theme === 'halloween') {
      // Play uploaded Halloween scream audio
      const audio = new Audio('/halloween-scream.mp3');
      audio.volume = 0.5;
      audio.play().catch(err => console.error('Error playing Halloween sound:', err));
      return;
    }
    
    if (theme === 'christmas') {
      // Play Christmas "Jingle Bells" audio
      const audio = new Audio(CHRISTMAS_SOUND_URL);
      audio.volume = 0.6;
      audio.play().catch(err => console.error('Error playing Christmas sound:', err));
      return;
    }

    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();

    // Default beep
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    oscillator.frequency.value = 800;
    oscillator.type = 'sine';
    gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.2);

    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.2);
  };

  const playCelebration = () => {
    if (!soundEnabled) return;
    if (theme === 'christmas') {
      // Play Christmas "Jingle Bells" audio
      const audio = new Audio(CHRISTMAS_SOUND_URL);
      audio.volume = 0.6;
      audio.play().catch(err => console.error('Error playing Christmas sound:', err));
      return;
    }

    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    
    if (theme === 'halloween') {
      // Spooky celebration
      const frequencies = [300, 250, 200, 150];
      frequencies.forEach((freq, index) => {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        oscillator.frequency.value = freq;
        oscillator.type = 'sawtooth';
        
        const startTime = audioContext.currentTime + (index * 0.2);
        gainNode.gain.setValueAtTime(0.25, startTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, startTime + 0.5);
        
        oscillator.start(startTime);
        oscillator.stop(startTime + 0.5);
      });
    } else {
      // Default celebration
      const frequencies = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      frequencies.forEach((freq, index) => {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        oscillator.frequency.value = freq;
        oscillator.type = 'sine';
        
        const startTime = audioContext.currentTime + (index * 0.15);
        gainNode.gain.setValueAtTime(0.2, startTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, startTime + 0.3);
        
        oscillator.start(startTime);
        oscillator.stop(startTime + 0.3);
      });
    }
  };

  const applyMonthlyPRs = (allPRs: PullRequest[], targetMonth: MonthSelection) => {
    setMonthlyPRs(allPRs);
    const { topEntries, bottomEntries, heatmap } = buildMonthlyStats(
      allPRs,
      targetMonth
    );
    setTopLeaderboard(topEntries);
    setBottomLeaderboard(bottomEntries);
    setHeatmapData(heatmap);
  };

  const fetchMonthlyLeaderboard = async (
    githubToken: string,
    targetMonth: MonthSelection,
    options?: { forceRefresh?: boolean }
  ) => {
    monthlyAbortRef.current?.abort();
    const cacheKey = getMonthKey(targetMonth);

    if (!options?.forceRefresh && monthlyCacheRef.current.has(cacheKey)) {
      applyMonthlyPRs(monthlyCacheRef.current.get(cacheKey)!, targetMonth);
      setIsMonthlyLoading(false);
      return;
    }

    const controller = new AbortController();
    monthlyAbortRef.current = controller;
    setIsMonthlyLoading(true);

    try {
      let login = userLoginRef.current;
      if (!login) {
        const userResponse = await fetch("https://api.github.com/user", {
          headers: {
            Authorization: `token ${githubToken}`,
            Accept: "application/vnd.github.v3+json",
          },
          signal: controller.signal,
        });

        if (!userResponse.ok) {
          throw new Error(`Failed to fetch user (${userResponse.status})`);
        }

        const user = await userResponse.json();
        login = user.login as string;
        userLoginRef.current = login;
      }

      const now = new Date();
      const rangeStart = new Date(targetMonth.year, targetMonth.month, 1, 0, 0, 0, 0);
      const rangeEnd = isCurrentMonth(targetMonth)
        ? now
        : new Date(targetMonth.year, targetMonth.month + 1, 0, 23, 59, 59, 999);

      // Fetch all PRs created in the selected month (splits the range to bypass the 1000-result cap)
      const fetched = await searchPRsCreatedBetween(
        githubToken,
        login,
        rangeStart,
        rangeEnd,
        controller.signal
      );

      if (controller.signal.aborted) return;

      // Dedupe in case a PR shows up in two sub-ranges
      const allPRs = Array.from(new Map(fetched.map((pr) => [pr.id, pr])).values());
      monthlyCacheRef.current.set(cacheKey, allPRs);
      applyMonthlyPRs(allPRs, targetMonth);
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        return;
      }
      console.error("Failed to fetch leaderboard:", error);
      toast({
        title: "Error",
        description: `Failed to load PR data for ${formatMonthLabel(targetMonth)}`,
        variant: "destructive",
      });
    } finally {
      if (monthlyAbortRef.current === controller) {
        setIsMonthlyLoading(false);
      }
    }
  };

  const fetchPRs = async (githubToken: string, showToast = true) => {
    setIsLoading(true);
    try {
      // Get the authenticated user
      const userResponse = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `token ${githubToken}`,
          Accept: "application/vnd.github.v3+json",
        },
      });

      if (!userResponse.ok) {
        throw new Error("Invalid token or authentication failed");
      }

      const user = await userResponse.json();
      userLoginRef.current = user.login;

      // Get all open pull requests in repositories owned by the token's account
      let allItems: PullRequest[] = [];
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const prsResponse = await fetch(
          `https://api.github.com/search/issues?q=type:pr+state:open+user:${user.login}&per_page=100&page=${page}`,
          {
            headers: {
              Authorization: `token ${githubToken}`,
              Accept: "application/vnd.github.v3+json",
            },
          }
        );

        if (!prsResponse.ok) {
          throw new Error("Failed to fetch pull requests");
        }

        const pageData = await prsResponse.json();
        allItems = [...allItems, ...pageData.items];
        hasMore = pageData.items.length === 100 && allItems.length < 1000;
        page++;
      }

      const data = { total_count: allItems.length, items: allItems };
      setPrCount(data.total_count);
      setOpenPRs(allItems);

      // Fetch unresolved comments for each PR
      const prCommentsPromises = data.items.map(async (pr: PullRequest) => {
        const prNumber = pr.html_url.split('/').pop();
        const repoUrl = pr.html_url.split('/pull/')[0];
        const [owner, repo] = repoUrl.split('/').slice(-2);
        
        try {
          const reviewCommentsResponse = await fetch(
            `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/comments`,
            {
              headers: {
                Authorization: `token ${githubToken}`,
                Accept: "application/vnd.github.v3+json",
              },
            }
          );
          
          if (reviewCommentsResponse.ok) {
            const comments = await reviewCommentsResponse.json();
            // Count unresolved comments (comments without a resolved state or in_reply_to_id that's unresolved)
            const unresolvedCount = comments.filter((comment: any) => 
              comment.in_reply_to_id === undefined || comment.in_reply_to_id === null
            ).length;
            return { prUser: pr.user.login, unresolvedCount };
          }
        } catch (error) {
          console.error('Error fetching comments for PR:', error);
        }
        return { prUser: pr.user.login, unresolvedCount: 0 };
      });
      
      const prCommentsResults = await Promise.all(prCommentsPromises);
      
      // Group PRs by creator and aggregate unresolved comments
      const creatorsMap = new Map<string, PRCreator>();
      data.items.forEach((pr: PullRequest, index: number) => {
        const login = pr.user.login;
        const unresolvedComments = prCommentsResults[index].unresolvedCount;
        
        if (creatorsMap.has(login)) {
          const creator = creatorsMap.get(login)!;
          creator.count++;
          creator.unresolvedComments += unresolvedComments;
        } else {
          creatorsMap.set(login, {
            login,
            avatar_url: pr.user.avatar_url,
            count: 1,
            unresolvedComments,
          });
        }
      });
      
      setPrCreators(Array.from(creatorsMap.values()));
      
      // Check for PR count changes and play sounds
      const newCount = data.total_count;
      const previousCount = previousPrCountRef.current;
      
      if (previousCount !== null) {
        // New PR appeared
        if (newCount > previousCount) {
          playBeep();
        }
        // All PRs reviewed
        if (previousCount > 0 && newCount === 0) {
          playCelebration();
        }
      }
      
      previousPrCountRef.current = newCount;
      setPrCount(newCount);
      setToken(githubToken);
      
      // Save token to localStorage
      localStorage.setItem("github_token", githubToken);
      
      if (showToast) {
        toast({
          title: "Success!",
          description: `Found ${data.total_count} pull request${data.total_count !== 1 ? 's' : ''} for review`,
        });
      }
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to fetch pull requests",
        variant: "destructive",
      });
      setPrCount(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleMonthChange = (nextMonth: MonthSelection) => {
    setSelectedMonth(nextMonth);
    setSelectedContributor(null);
    if (token) {
      fetchMonthlyLeaderboard(token, nextMonth);
    }
  };

  const handleRefresh = () => {
    if (token) {
      fetchPRs(token);
      fetchMonthlyLeaderboard(token, selectedMonth, { forceRefresh: true });
    }
  };

  const handleLogout = () => {
    monthlyAbortRef.current?.abort();
    monthlyCacheRef.current.clear();
    userLoginRef.current = null;
    setToken("");
    setPrCount(null);
    setPrCreators([]);
    setTopLeaderboard([]);
    setBottomLeaderboard([]);
    setHeatmapData([]);
    setMonthlyPRs([]);
    setOpenPRs([]);
    setSelectedContributor(null);
    setSelectedCreator(null);
    setSelectedMonth(getCurrentMonth());
    setIsMonthlyLoading(false);
    previousPrCountRef.current = null;
    
    // Clear token from localStorage
    localStorage.removeItem("github_token");
    
    toast({
      title: "Logged out",
      description: "Your GitHub token has been removed",
    });
  };

  // Auto-refresh every 30 seconds
  useEffect(() => {
    if (!token) return;

    const interval = setInterval(() => {
      fetchPRs(token, false); // Silent refresh, no toast
    }, 30000); // 30 seconds

    return () => clearInterval(interval);
  }, [token]);

  const viewingCurrentMonth = isCurrentMonth(selectedMonth);
  const selectedMonthLabel = formatMonthLabel(selectedMonth);
  const leaderboardPeriodLabel = viewingCurrentMonth
    ? "this month"
    : `in ${selectedMonthLabel}`;
  const heatmapPeriodLabel = viewingCurrentMonth
    ? "This Month"
    : selectedMonthLabel;
  const contributorDialogDescription = viewingCurrentMonth
    ? "Pull requests opened this month in your repositories"
    : `Pull requests opened in ${selectedMonthLabel} in your repositories`;

  return (
    <div className="min-h-screen bg-background p-6 relative overflow-hidden">
      {/* Theme-specific background animations */}
      {theme === 'halloween' && (
        <>
          <div className="halloween-bat halloween-bat-1">🦇</div>
          <div className="halloween-bat halloween-bat-2">🦇</div>
          <div className="halloween-bat halloween-bat-3">🦇</div>
          <div className="halloween-skeleton halloween-skeleton-1">💀</div>
          <div className="halloween-skeleton halloween-skeleton-2">💀</div>
        </>
      )}
      {theme === 'christmas' && (
        <>
          <div className="snowflake snowflake-1">❄️</div>
          <div className="snowflake snowflake-2">❄️</div>
          <div className="snowflake snowflake-3">❄️</div>
          <div className="snowflake snowflake-4">❄️</div>
          <div className="snowflake snowflake-5">❄️</div>
          <div className="snowflake snowflake-6">❄️</div>
        </>
      )}
      
      {prCount !== null && (
        <div className="fixed top-6 left-6 right-6 flex flex-wrap items-center justify-between gap-3 z-10 pointer-events-none">
          <div className="pointer-events-auto">
            <MonthSelector
              value={selectedMonth}
              onChange={handleMonthChange}
              isLoading={isMonthlyLoading}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 pointer-events-auto">
            <ThemeSelector />
            <div className="flex items-center gap-2 bg-background border rounded-md px-3 py-2">
              <Checkbox 
                id="sound-toggle"
                checked={soundEnabled}
                onCheckedChange={(checked) => setSoundEnabled(checked as boolean)}
              />
              <Label 
                htmlFor="sound-toggle" 
                className="text-sm cursor-pointer flex items-center gap-1"
              >
                <Volume2 className="w-4 h-4" />
                Sound
              </Label>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => playBeep(true)}
              className="gap-2"
              title="Preview the current theme's notification sound"
            >
              <Play className="w-4 h-4" />
              Play
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={isLoading || isMonthlyLoading}
              className="gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading || isMonthlyLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="gap-2"
            >
              <LogOut className="w-4 h-4" />
              Logout
            </Button>
          </div>
        </div>
      )}
      
      {prCount === null ? (
        <Landing>
          <TokenInput
            onSubmit={(t) => {
              monthlyCacheRef.current.clear();
              userLoginRef.current = null;
              const initialMonth = getCurrentMonth();
              setSelectedMonth(initialMonth);
              fetchPRs(t);
              fetchMonthlyLeaderboard(t, initialMonth);
            }}
            isLoading={isLoading}
          />
        </Landing>
      ) : (
        <div className="grid grid-cols-3 grid-rows-1 gap-6 h-[calc(100dvh-3rem)] pt-20 px-6">
          <div className="flex justify-center border-r pr-6 min-h-0">
            <div className="w-full max-w-lg h-full min-h-0">
              <PRLeaderboard
                topEntries={topLeaderboard}
                bottomEntries={bottomLeaderboard}
                onSelectContributor={setSelectedContributor}
                periodLabel={leaderboardPeriodLabel}
                isLoading={isMonthlyLoading}
              />
            </div>
          </div>
          
          <div className="flex justify-center border-r pr-6">
            <div className="w-full max-w-lg">
              <PRHeatmap
                data={heatmapData}
                periodLabel={heatmapPeriodLabel}
                isLoading={isMonthlyLoading}
              />
            </div>
          </div>
          
          <div className="flex justify-center pr-6 min-h-0">
            <div className="w-full max-w-lg h-full min-h-0 overflow-y-auto space-y-8">
              <PRCounter count={prCount} />
              <PRCreatorCards
                creators={prCreators}
                onSelectCreator={setSelectedCreator}
              />
            </div>
          </div>
        </div>
      )}

      <ContributorPRsDialog
        contributor={selectedContributor}
        prs={monthlyPRs.filter(
          (pr) => pr.user.login === selectedContributor?.login
        )}
        description={contributorDialogDescription}
        onOpenChange={(open) => {
          if (!open) setSelectedContributor(null);
        }}
      />

      <ContributorPRsDialog
        contributor={
          selectedCreator
            ? {
                login: selectedCreator.login,
                avatar_url: selectedCreator.avatar_url,
                prCount: selectedCreator.count,
              }
            : null
        }
        prs={openPRs.filter(
          (pr) => pr.user.login === selectedCreator?.login
        )}
        description="Open pull requests in your repositories"
        onOpenChange={(open) => {
          if (!open) setSelectedCreator(null);
        }}
      />
    </div>
  );
};

export default Index;
