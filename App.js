import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Alert,
  StatusBar,
  TextInput,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';

const STORAGE_KEY = '@playmusic_state_v1';
const MIN_DURATION_SECONDS = 10;
const PROGRESS_SEGMENTS = 40;
const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const ACCENT_OPTIONS = [
  { key: 'green', name: 'Hijau', color: '#1DB954' },
  { key: 'blue', name: 'Biru', color: '#3B82F6' },
  { key: 'purple', name: 'Ungu', color: '#A855F7' },
  { key: 'orange', name: 'Oranye', color: '#F97316' },
  { key: 'red', name: 'Merah', color: '#EF4444' },
];

function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function cleanFileName(name = '') {
  return name.replace(/\.[^/.]+$/, '');
}

function PlayMusicApp() {
  const [mediaFiles, setMediaFiles] = useState([]);
  const [manualFiles, setManualFiles] = useState([]);
  const [currentTrackUri, setCurrentTrackUri] = useState(null);
  const [activePlaybackUris, setActivePlaybackUris] = useState([]); // Konteks urutan playlist/sort aktif
  const [activeTab, setActiveTab] = useState('Home'); // 'Home' | 'Search' | 'Library'
  const [libraryFilter, setLibraryFilter] = useState('All'); // 'All' | 'Liked' | 'Video' | playlistId
  const [sortBy, setSortBy] = useState('default'); // 'default' | 'az' | 'za' | 'duration'
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [isRepeat, setIsRepeat] = useState(false);
  const [favorites, setFavorites] = useState({});
  const [playlists, setPlaylists] = useState([]); // [{ id, name, uris: [] }]
  const [aliases, setAliases] = useState({}); // { [uri]: 'Judul Baru' }
  const [recentlyPlayed, setRecentlyPlayed] = useState([]); // [uri, ...]
  const [playQueue, setPlayQueue] = useState([]); // [uri, ...]
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [accentColor, setAccentColor] = useState('#1DB954');
  const [searchQuery, setSearchQuery] = useState('');
  const [scanStatus, setScanStatus] = useState('');
  const [isLoaded, setIsLoaded] = useState(false);

  // Modal Playlist, Rename & Opsi Lagu
  const [isCreatePlaylistOpen, setIsCreatePlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [trackMenuTarget, setTrackMenuTarget] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameInput, setRenameInput] = useState('');

  // Sleep Timer
  const [sleepEndTime, setSleepEndTime] = useState(null);
  const [sleepAfterTrack, setSleepAfterTrack] = useState(false);
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0);

  // Cek Update Manual
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState('');

  const shouldAutoPlayRef = useRef(false);

  // Ref agar listener didJustFinish selalu membaca state terbaru (bebas stale closure)
  const latestStateRef = useRef({});
  latestStateRef.current = {
    mediaFiles,
    activePlaybackUris,
    currentTrackUri,
    playQueue,
    isShuffle,
    isRepeat,
    sleepAfterTrack,
  };

  const getDisplayName = (item) => {
    if (!item) return '';
    return aliases[item.uri] || cleanFileName(item.name);
  };

  const currentTrack = useMemo(
    () => mediaFiles.find((m) => m.uri === currentTrackUri) || null,
    [mediaFiles, currentTrackUri]
  );

  const player = useAudioPlayer(currentTrack ? { uri: currentTrack.uri } : null);
  const status = useAudioPlayerStatus(player);

  // 1. Load data tersimpan dari AsyncStorage
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
    });

    const loadSavedState = async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.favorites) setFavorites(parsed.favorites);
          if (parsed.aliases) setAliases(parsed.aliases);
          if (Array.isArray(parsed.recentlyPlayed)) setRecentlyPlayed(parsed.recentlyPlayed);
          if (parsed.accentColor) setAccentColor(parsed.accentColor);
          if (typeof parsed.playbackSpeed === 'number') setPlaybackSpeed(parsed.playbackSpeed);
          if (Array.isArray(parsed.manualFiles)) {
            setManualFiles(parsed.manualFiles);
            setMediaFiles(parsed.manualFiles);
          }
          if (Array.isArray(parsed.playlists)) setPlaylists(parsed.playlists);
          if (typeof parsed.isShuffle === 'boolean') setIsShuffle(parsed.isShuffle);
          if (typeof parsed.isRepeat === 'boolean') setIsRepeat(parsed.isRepeat);
          if (parsed.sortBy) setSortBy(parsed.sortBy);
          if (parsed.lastTrackUri) {
            shouldAutoPlayRef.current = false;
            setCurrentTrackUri(parsed.lastTrackUri);
          }
        }
      } catch (e) {
        // Abaikan jika gagal membaca storage pertama kali
      } finally {
        setIsLoaded(true);
        scanDeviceMedia();
      }
    };

    loadSavedState();
  }, []);

  // 2. Simpan otomatis ke AsyncStorage
  useEffect(() => {
    if (!isLoaded) return;
    const saveState = async () => {
      try {
        const payload = {
          favorites,
          aliases,
          recentlyPlayed,
          accentColor,
          playbackSpeed,
          manualFiles,
          playlists,
          isShuffle,
          isRepeat,
          sortBy,
          lastTrackUri: currentTrackUri,
        };
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch (e) {
        // Abaikan error penyimpanan sementara
      }
    };
    saveState();
  }, [
    isLoaded,
    favorites,
    aliases,
    recentlyPlayed,
    accentColor,
    playbackSpeed,
    manualFiles,
    playlists,
    isShuffle,
    isRepeat,
    sortBy,
    currentTrackUri,
  ]);

  // 3. Putar lagu, terapkan kecepatan putar & aktifkan kontrol Lock Screen
  useEffect(() => {
    if (currentTrack && player) {
      try {
        if (player.setActiveForLockScreen) {
          player.setActiveForLockScreen(
            true,
            {
              title: getDisplayName(currentTrack),
              artist: currentTrack.mimeType?.startsWith('video')
                ? 'Video • Audio Mode'
                : 'PlayMusic Lokal',
            },
            {
              showSeekBackward: true,
              showSeekForward: true,
            }
          );
        }
        if (typeof player.setPlaybackRate === 'function') {
          player.setPlaybackRate(playbackSpeed);
        }
      } catch (e) {
        // Normal jika metode tertentu belum didukung
      }
      if (shouldAutoPlayRef.current) {
        player.play();
      }
    }
  }, [currentTrackUri]);

  // Terapkan ulang kecepatan putar saat lagu aktif / status playing berubah (fix reset 1x di Android)
  useEffect(() => {
    if (player && typeof player.setPlaybackRate === 'function') {
      try {
        player.setPlaybackRate(playbackSpeed);
      } catch (e) {
        // Abaikan
      }
    }
  }, [playbackSpeed, player, status?.playing]);

  // 4. Lagu selesai -> baca state terbaru dari ref
  useEffect(() => {
    if (!status?.didJustFinish) return;
    const latest = latestStateRef.current;
    if (latest.mediaFiles.length === 0) return;

    if (latest.sleepAfterTrack) {
      setSleepAfterTrack(false);
      if (player) player.pause();
      return;
    }
    if (latest.isRepeat) {
      if (player) {
        player.seekTo(0);
        player.play();
      }
      return;
    }
    playNext();
  }, [status?.didJustFinish]);

  // 5. Interval hitung mundur Sleep Timer
  useEffect(() => {
    if (!sleepEndTime) {
      setSleepRemainingSec(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.round((sleepEndTime - Date.now()) / 1000));
      setSleepRemainingSec(diff);
      if (diff <= 0) {
        setSleepEndTime(null);
        if (player) player.pause();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [sleepEndTime, player]);

  // 6. Scan otomatis (Khusus Musik/Audio; Video manual lewat tombol +)
  const scanDeviceMedia = async () => {
    try {
      setScanStatus('Memindai musik di memori HP...');
      const perm = await MediaLibrary.requestPermissionsAsync();

      if (perm.status !== 'granted') {
        setScanStatus(
          `Izin ditolak (${perm.status}). Buka Pengaturan HP -> Aplikasi -> PlayMusic -> Izin -> Musik dan audio -> Izinkan.`
        );
        return;
      }

      const media = await MediaLibrary.getAssetsAsync({
        mediaType: ['audio'],
        first: 500,
      });

      const validAssets = (media.assets || [])
        .filter((asset) => !asset.duration || asset.duration >= MIN_DURATION_SECONDS)
        .map((asset) => ({
          uri: asset.uri,
          name: asset.filename || 'Audio tanpa nama',
          mimeType: 'audio/mpeg',
          duration: asset.duration || 0,
          source: 'auto',
        }));

      setScanStatus(
        validAssets.length === 0
          ? 'Belum ada musik lokal ditemukan. Tekan + untuk pilih file manual.'
          : ''
      );

      setMediaFiles((prev) => {
        const existingUris = new Set(prev.map((item) => item.uri));
        const newItems = validAssets.filter((item) => !existingUris.has(item.uri));
        return [...prev, ...newItems];
      });
    } catch (error) {
      setScanStatus(`Error scan: ${error?.message || String(error)}`);
    }
  };

  // 7. Pilih file manual (Audio & Video)
  const pickMedia = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['audio/*', 'video/*'],
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets) {
        const picked = result.assets.map((asset) => ({
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType || 'audio/mpeg',
          duration: 0,
          source: 'manual',
        }));

        setManualFiles((prev) => {
          const existingUris = new Set(prev.map((item) => item.uri));
          const newItems = picked.filter((item) => !existingUris.has(item.uri));
          return [...prev, ...newItems];
        });

        setMediaFiles((prev) => {
          const existingUris = new Set(prev.map((item) => item.uri));
          const newItems = picked.filter((item) => !existingUris.has(item.uri));
          return [...prev, ...newItems];
        });
      }
    } catch (error) {
      Alert.alert('Error', 'Gagal memilih file: ' + error.message);
    }
  };

  // 8. Cek EAS Update Manual
  const checkForUpdates = async () => {
    setIsCheckingUpdate(true);
    setUpdateMsg('Memeriksa pembaruan...');
    try {
      const update = await Updates.checkForUpdateAsync();
      if (update.isAvailable) {
        setUpdateMsg('Update ditemukan! Mengunduh...');
        await Updates.fetchUpdateAsync();
        setUpdateMsg('Update siap, memuat ulang aplikasi...');
        await Updates.reloadAsync();
      } else {
        setUpdateMsg('Aplikasi sudah menggunakan versi terbaru.');
      }
    } catch (e) {
      setUpdateMsg(`Gagal cek update: ${e?.message || 'Cek koneksi internet.'}`);
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const recordRecentlyPlayed = (uri) => {
    setRecentlyPlayed((prev) => [uri, ...prev.filter((u) => u !== uri)].slice(0, 10));
  };

  const playTrackByUri = (uri, contextList = null) => {
    shouldAutoPlayRef.current = true;
    recordRecentlyPlayed(uri);
    if (Array.isArray(contextList) && contextList.length > 0) {
      setActivePlaybackUris(contextList.map((m) => m.uri));
    }
    if (uri === currentTrackUri && player) {
      player.play();
    } else {
      setCurrentTrackUri(uri);
    }
  };

  const playRandomInstant = () => {
    if (mediaFiles.length === 0) return;
    const randomTrack = mediaFiles[Math.floor(Math.random() * mediaFiles.length)];
    playTrackByUri(randomTrack.uri, mediaFiles);
  };

  const playAllTracks = (list = mediaFiles) => {
    if (list.length === 0) return;
    const target = isShuffle
      ? list[Math.floor(Math.random() * list.length)]
      : list[0];
    playTrackByUri(target.uri, list);
  };

  // Play Queue Actions
  const addPlayNext = (uri) => {
    setPlayQueue((prev) => [uri, ...prev.filter((u) => u !== uri)]);
    setTrackMenuTarget(null);
    Alert.alert('Antrean', 'Ditambahkan sebagai lagu berikutnya.');
  };

  const addToQueue = (uri) => {
    setPlayQueue((prev) => (prev.includes(uri) ? prev : [...prev, uri]));
    setTrackMenuTarget(null);
    Alert.alert('Antrean', 'Ditambahkan ke akhir antrean putar.');
  };

  const removeFromQueue = (uri) => {
    setPlayQueue((prev) => prev.filter((u) => u !== uri));
  };

  const removeTrack = (uri) => {
    Alert.alert('Hapus Lagu', 'Hapus lagu ini dari daftar putar?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: () => {
          setManualFiles((prev) => prev.filter((m) => m.uri !== uri));
          setMediaFiles((prev) => prev.filter((m) => m.uri !== uri));
          setActivePlaybackUris((prev) => prev.filter((u) => u !== uri));
          setRecentlyPlayed((prev) => prev.filter((u) => u !== uri));
          setPlayQueue((prev) => prev.filter((u) => u !== uri));
          setPlaylists((prev) =>
            prev.map((pl) => ({ ...pl, uris: pl.uris.filter((u) => u !== uri) }))
          );
          if (currentTrackUri === uri) {
            setCurrentTrackUri(null);
            setIsPlayerOpen(false);
          }
          setTrackMenuTarget(null);
        },
      },
    ]);
  };

  const openRenameModal = (item) => {
    setTrackMenuTarget(null);
    setRenameTarget(item);
    setRenameInput(getDisplayName(item));
  };

  const saveRename = () => {
    if (!renameTarget) return;
    const trimmed = renameInput.trim();
    setAliases((prev) => {
      const next = { ...prev };
      if (!trimmed) {
        delete next[renameTarget.uri];
      } else {
        next[renameTarget.uri] = trimmed;
      }
      return next;
    });
    setRenameTarget(null);
    setRenameInput('');
  };

  const togglePlayPause = () => {
    if (!currentTrack || !player) return;
    if (status?.playing) {
      player.pause();
    } else {
      shouldAutoPlayRef.current = true;
      player.play();
    }
  };

  const skipSeconds = (delta) => {
    if (!player || !status) return;
    const curr = status.currentTime || 0;
    const dur = status.duration || 0;
    const target = Math.max(0, Math.min(dur > 0 ? dur : curr + Math.abs(delta), curr + delta));
    player.seekTo(target);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackSpeed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackSpeed(next);
  };

  const getPlaybackUriList = (latest) => {
    const validMediaSet = new Set(latest.mediaFiles.map((m) => m.uri));
    const filteredContext = latest.activePlaybackUris.filter((u) => validMediaSet.has(u));
    if (filteredContext.length > 0) return filteredContext;
    return latest.mediaFiles.map((m) => m.uri);
  };

  const playNext = () => {
    const latest = latestStateRef.current;
    const uriList = getPlaybackUriList(latest);
    if (uriList.length === 0) return;
    shouldAutoPlayRef.current = true;

    if (latest.playQueue.length > 0) {
      const [nextUri, ...rest] = latest.playQueue;
      setPlayQueue(rest);
      recordRecentlyPlayed(nextUri);
      setCurrentTrackUri(nextUri);
      return;
    }

    const currentIdx = uriList.indexOf(latest.currentTrackUri);
    let nextUri;
    if (latest.isShuffle && uriList.length > 1) {
      let nextIdx = currentIdx;
      while (nextIdx === currentIdx) {
        nextIdx = Math.floor(Math.random() * uriList.length);
      }
      nextUri = uriList[nextIdx];
    } else {
      const nextIdx = (currentIdx + 1) % uriList.length;
      nextUri = uriList[nextIdx];
    }
    recordRecentlyPlayed(nextUri);
    setCurrentTrackUri(nextUri);
  };

  const playPrevious = () => {
    const latest = latestStateRef.current;
    const uriList = getPlaybackUriList(latest);
    if (uriList.length === 0) return;
    if (status?.currentTime && status.currentTime > 3) {
      player.seekTo(0);
    } else {
      shouldAutoPlayRef.current = true;
      const currentIdx = uriList.indexOf(latest.currentTrackUri);
      const prevIdx = (currentIdx - 1 + uriList.length) % uriList.length;
      const prevUri = uriList[prevIdx];
      recordRecentlyPlayed(prevUri);
      setCurrentTrackUri(prevUri);
    }
  };

  const toggleFavorite = (uri) => {
    setFavorites((prev) => ({ ...prev, [uri]: !prev[uri] }));
  };

  const seekToSegment = (segIndex) => {
    if (!player || !status?.duration) return;
    const target = (segIndex / (PROGRESS_SEGMENTS - 1)) * status.duration;
    player.seekTo(target);
  };

  // Custom Playlist Actions
  const createPlaylist = () => {
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    const newPl = {
      id: 'pl-' + Date.now(),
      name: trimmed,
      uris: [],
    };
    setPlaylists((prev) => [...prev, newPl]);
    setNewPlaylistName('');
    setIsCreatePlaylistOpen(false);
  };

  const deletePlaylist = (plId) => {
    Alert.alert('Hapus Playlist', 'Hapus playlist ini?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: () => {
          setPlaylists((prev) => prev.filter((p) => p.id !== plId));
          if (libraryFilter === plId) setLibraryFilter('All');
        },
      },
    ]);
  };

  const toggleTrackInPlaylist = (plId, uri) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== plId) return pl;
        const exists = pl.uris.includes(uri);
        return {
          ...pl,
          uris: exists ? pl.uris.filter((u) => u !== uri) : [...pl.uris, uri],
        };
      })
    );
  };

  const cycleSort = () => {
    const order = ['default', 'az', 'za', 'duration'];
    const next = order[(order.indexOf(sortBy) + 1) % order.length];
    setSortBy(next);
  };

  const sortLabel = {
    default: 'Default',
    az: 'A - Z',
    za: 'Z - A',
    duration: 'Durasi',
  }[sortBy];

  const applySort = (list) => {
    const copy = [...list];
    if (sortBy === 'az') {
      copy.sort((a, b) => getDisplayName(a).localeCompare(getDisplayName(b)));
    } else if (sortBy === 'za') {
      copy.sort((a, b) => getDisplayName(b).localeCompare(getDisplayName(a)));
    } else if (sortBy === 'duration') {
      copy.sort((a, b) => (b.duration || 0) - (a.duration || 0));
    }
    return copy;
  };

  const recentlyPlayedItems = useMemo(
    () =>
      recentlyPlayed
        .map((uri) => mediaFiles.find((m) => m.uri === uri))
        .filter(Boolean),
    [recentlyPlayed, mediaFiles]
  );

  const queueItems = useMemo(
    () =>
      playQueue
        .map((uri) => mediaFiles.find((m) => m.uri === uri))
        .filter(Boolean),
    [playQueue, mediaFiles]
  );

  const likedCount = useMemo(
    () => mediaFiles.filter((m) => favorites[m.uri]).length,
    [mediaFiles, favorites]
  );

  const filteredSearch = useMemo(() => {
    if (!searchQuery.trim()) return mediaFiles;
    const q = searchQuery.toLowerCase();
    return mediaFiles.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        getDisplayName(f).toLowerCase().includes(q)
    );
  }, [mediaFiles, searchQuery, aliases]);

  const filteredLibrary = useMemo(() => {
    let base = mediaFiles;
    if (libraryFilter === 'Liked') {
      base = mediaFiles.filter((m) => favorites[m.uri]);
    } else if (libraryFilter === 'Video') {
      base = mediaFiles.filter((m) => m.mimeType?.startsWith('video'));
    } else if (libraryFilter.startsWith('pl-')) {
      const pl = playlists.find((p) => p.id === libraryFilter);
      base = pl ? mediaFiles.filter((m) => pl.uris.includes(m.uri)) : [];
    }
    return applySort(base);
  }, [mediaFiles, libraryFilter, favorites, playlists, sortBy, aliases]);

  const progressRatio =
    status?.duration && status.duration > 0
      ? Math.min(1, status.currentTime / status.duration)
      : 0;

  const isPlaying = Boolean(status?.playing);

  const renderSongRow = (item, contextList = mediaFiles) => {
    const isActive = currentTrack?.uri === item.uri;
    const isVideo = item.mimeType?.startsWith('video');
    const isLiked = Boolean(favorites[item.uri]);

    return (
      <TouchableOpacity
        key={item.uri}
        style={styles.songRow}
        activeOpacity={0.7}
        onPress={() => playTrackByUri(item.uri, contextList)}
      >
        <View style={[styles.songThumb, isVideo && styles.songThumbVideo]}>
          <Ionicons
            name={isVideo ? 'videocam' : 'musical-notes'}
            size={20}
            color={isActive ? accentColor : '#B3B3B3'}
          />
        </View>

        <View style={styles.songInfo}>
          <Text
            style={[styles.songTitle, isActive && { color: accentColor }]}
            numberOfLines={1}
          >
            {getDisplayName(item)}
          </Text>
          <Text style={styles.songMeta} numberOfLines={1}>
            {isVideo ? 'Video • Audio Mode' : 'Audio Lokal'}
            {item.duration > 0 ? ` • ${formatTime(item.duration)}` : ''}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => toggleFavorite(item.uri)}
          style={styles.rowIconBtn}
        >
          <Ionicons
            name={isLiked ? 'heart' : 'heart-outline'}
            size={20}
            color={isLiked ? accentColor : '#B3B3B3'}
          />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setTrackMenuTarget(item)}
          style={styles.rowIconBtn}
        >
          <Ionicons name="ellipsis-vertical" size={18} color="#B3B3B3" />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="#121212" />

      {/* ===== TAB: HOME ===== */}
      {activeTab === 'Home' && (
        <ScrollView
          style={styles.screen}
          contentContainerStyle={{ paddingBottom: 155 }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.homeHeader}>
            <Text style={styles.greeting}>{getGreeting()}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={styles.addHeaderBtn} onPress={scanDeviceMedia}>
                <Ionicons name="refresh" size={19} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.addHeaderBtn} onPress={pickMedia}>
                <Ionicons name="add" size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.addHeaderBtn}
                onPress={() => {
                  setUpdateMsg('');
                  setIsSettingsOpen(true);
                }}
              >
                <Ionicons name="settings-outline" size={19} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          {scanStatus !== '' && (
            <TouchableOpacity style={styles.statusBanner} onPress={scanDeviceMedia}>
              <Ionicons name="information-circle-outline" size={18} color={accentColor} />
              <Text style={styles.statusBannerText}>{scanStatus}</Text>
            </TouchableOpacity>
          )}

          {/* Filter Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginBottom: 18 }}
            contentContainerStyle={{ gap: 8 }}
          >
            <TouchableOpacity
              style={[styles.pill, { backgroundColor: accentColor }]}
              onPress={() => {
                setLibraryFilter('All');
                setActiveTab('Library');
              }}
            >
              <Text style={[styles.pillText, styles.pillTextActive]}>Semua</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.pill}
              onPress={() => {
                setLibraryFilter('Liked');
                setActiveTab('Library');
              }}
            >
              <Text style={styles.pillText}>Disukai ({likedCount})</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.pill}
              onPress={() => {
                setLibraryFilter('Video');
                setActiveTab('Library');
              }}
            >
              <Text style={styles.pillText}>Video Audio</Text>
            </TouchableOpacity>
            {playlists.map((pl) => (
              <TouchableOpacity
                key={pl.id}
                style={styles.pill}
                onPress={() => {
                  setLibraryFilter(pl.id);
                  setActiveTab('Library');
                }}
              >
                <Text style={styles.pillText}>{pl.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Quick Picks Grid */}
          <View style={styles.quickGrid}>
            <TouchableOpacity
              style={styles.quickCard}
              onPress={() => {
                setLibraryFilter('Liked');
                setActiveTab('Library');
              }}
            >
              <View style={[styles.quickThumb, { backgroundColor: '#450AF5' }]}>
                <Ionicons name="heart" size={22} color="#FFFFFF" />
              </View>
              <Text style={styles.quickTitle} numberOfLines={1}>
                Liked Songs
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.quickCard} onPress={playRandomInstant}>
              <View style={[styles.quickThumb, { backgroundColor: accentColor }]}>
                <Ionicons name="shuffle" size={22} color="#000000" />
              </View>
              <Text style={styles.quickTitle} numberOfLines={1}>
                Acak Instan
              </Text>
            </TouchableOpacity>

            {mediaFiles.slice(0, 4).map((item) => (
              <TouchableOpacity
                key={'q-' + item.uri}
                style={styles.quickCard}
                onPress={() => playTrackByUri(item.uri, mediaFiles)}
              >
                <View style={styles.quickThumb}>
                  <Ionicons
                    name={
                      item.mimeType?.startsWith('video')
                        ? 'videocam'
                        : 'musical-note'
                    }
                    size={20}
                    color="#FFFFFF"
                  />
                </View>
                <Text style={styles.quickTitle} numberOfLines={1}>
                  {getDisplayName(item)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Section: Baru Diputar (Recently Played) */}
          {recentlyPlayedItems.length > 0 && (
            <View style={{ marginBottom: 22 }}>
              <Text style={[styles.sectionTitle, { marginBottom: 12 }]}>
                Baru Diputar
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12 }}
              >
                {recentlyPlayedItems.map((item) => {
                  const isActive = currentTrack?.uri === item.uri;
                  return (
                    <TouchableOpacity
                      key={'rec-' + item.uri}
                      style={styles.recentCard}
                      onPress={() => playTrackByUri(item.uri, recentlyPlayedItems)}
                    >
                      <View
                        style={[
                          styles.recentArt,
                          isActive && { borderColor: accentColor, borderWidth: 2 },
                        ]}
                      >
                        <Ionicons
                          name={
                            item.mimeType?.startsWith('video')
                              ? 'videocam'
                              : 'musical-notes'
                          }
                          size={34}
                          color={isActive ? accentColor : '#B3B3B3'}
                        />
                      </View>
                      <Text
                        style={[
                          styles.recentTitle,
                          isActive && { color: accentColor },
                        ]}
                        numberOfLines={1}
                      >
                        {getDisplayName(item)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* Section: Daftar Lagu + Play All */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Daftar Lagu ({mediaFiles.length})</Text>
            {mediaFiles.length > 0 && (
              <TouchableOpacity
                style={[styles.playAllSmallBtn, { backgroundColor: accentColor }]}
                onPress={() => playAllTracks(mediaFiles)}
              >
                <Ionicons name="play" size={14} color="#000000" />
                <Text style={styles.playAllSmallText}>Putar Semua</Text>
              </TouchableOpacity>
            )}
          </View>

          {mediaFiles.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="disc-outline" size={46} color={accentColor} />
              <Text style={styles.emptyTitle}>Koleksi masih kosong</Text>
              <Text style={styles.emptySub}>
                Tekan tombol refresh untuk scan musik otomatis atau pilih file manual (termasuk video) dari HP.
              </Text>
              <TouchableOpacity
                style={[styles.spotifyBtn, { backgroundColor: accentColor }]}
                onPress={pickMedia}
              >
                <Text style={styles.spotifyBtnText}>Pilih Lagu / Video</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View>{mediaFiles.map((item) => renderSongRow(item, mediaFiles))}</View>
          )}
        </ScrollView>
      )}

      {/* ===== TAB: SEARCH ===== */}
      {activeTab === 'Search' && (
        <View style={styles.screen}>
          <Text style={styles.pageTitle}>Cari</Text>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={20} color="#121212" />
            <TextInput
              style={styles.searchInput}
              placeholder="Apa yang ingin kamu dengarkan?"
              placeholderTextColor="#535353"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery !== '' && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={20} color="#535353" />
              </TouchableOpacity>
            )}
          </View>

          <FlatList
            data={filteredSearch}
            keyExtractor={(item) => item.uri}
            renderItem={({ item }) => renderSongRow(item, filteredSearch)}
            contentContainerStyle={{ paddingBottom: 155 }}
            ListEmptyComponent={
              <Text style={styles.emptySearchText}>
                {mediaFiles.length === 0
                  ? 'Belum ada file ditambahkan. Tekan tombol + di Home atau Library.'
                  : 'Lagu tidak ditemukan.'}
              </Text>
            }
          />
        </View>
      )}

      {/* ===== TAB: LIBRARY ===== */}
      {activeTab === 'Library' && (
        <View style={styles.screen}>
          <View style={styles.libraryHeader}>
            <Text style={styles.pageTitle}>Koleksi Kamu</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                style={styles.addHeaderBtn}
                onPress={() => setIsCreatePlaylistOpen(true)}
              >
                <Ionicons name="list-outline" size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.addHeaderBtn} onPress={scanDeviceMedia}>
                <Ionicons name="refresh" size={19} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.addHeaderBtn} onPress={pickMedia}>
                <Ionicons name="add" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ maxHeight: 40, marginBottom: 14 }}
            contentContainerStyle={{ gap: 8 }}
          >
            {[
              { key: 'All', label: `Semua (${mediaFiles.length})` },
              { key: 'Liked', label: `Disukai (${likedCount})` },
              { key: 'Video', label: 'Video Audio' },
              ...playlists.map((p) => ({
                key: p.id,
                label: `${p.name} (${p.uris.length})`,
              })),
            ].map((f) => {
              const active = libraryFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.pill, active && { backgroundColor: accentColor }]}
                  onPress={() => setLibraryFilter(f.key)}
                  onLongPress={() => f.key.startsWith('pl-') && deletePlaylist(f.key)}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.libraryPlayBar}>
            <TouchableOpacity style={styles.sortBtn} onPress={cycleSort}>
              <Ionicons name="swap-vertical" size={16} color="#FFFFFF" />
              <Text style={styles.sortBtnText}>Urutkan: {sortLabel}</Text>
            </TouchableOpacity>

            <View style={styles.libraryActions}>
              <TouchableOpacity
                onPress={() => setIsShuffle(!isShuffle)}
                style={{ marginRight: 16 }}
              >
                <Ionicons
                  name="shuffle"
                  size={24}
                  color={isShuffle ? accentColor : '#B3B3B3'}
                />
              </TouchableOpacity>
              {filteredLibrary.length > 0 && (
                <TouchableOpacity
                  style={[styles.circlePlayGreen, { backgroundColor: accentColor }]}
                  onPress={() => playAllTracks(filteredLibrary)}
                >
                  <Ionicons name="play" size={22} color="#000000" style={{ marginLeft: 2 }} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <FlatList
            data={filteredLibrary}
            keyExtractor={(item) => item.uri}
            renderItem={({ item }) => renderSongRow(item, filteredLibrary)}
            contentContainerStyle={{ paddingBottom: 155 }}
            ListEmptyComponent={
              <Text style={styles.emptySearchText}>
                Tidak ada lagu di kategori ini.
              </Text>
            }
          />
        </View>
      )}

      {/* ===== MINI PLAYER ===== */}
      {currentTrack && (
        <TouchableOpacity
          style={styles.miniPlayer}
          activeOpacity={0.92}
          onPress={() => setIsPlayerOpen(true)}
        >
          <View style={styles.miniPlayerTop}>
            <View style={[styles.miniArt, { backgroundColor: accentColor }]}>
              <Ionicons
                name={
                  currentTrack.mimeType?.startsWith('video')
                    ? 'videocam'
                    : 'musical-notes'
                }
                size={20}
                color="#000000"
              />
            </View>
            <View style={styles.miniMeta}>
              <Text style={styles.miniTitle} numberOfLines={1}>
                {getDisplayName(currentTrack)}
              </Text>
              <Text style={styles.miniSub} numberOfLines={1}>
                {currentTrack.mimeType?.startsWith('video')
                  ? 'Video • Audio Mode'
                  : 'Audio Lokal'}
                {sleepRemainingSec > 0
                  ? ` • Timer ${formatTime(sleepRemainingSec)}`
                  : sleepAfterTrack
                  ? ' • Stop akhir lagu'
                  : ''}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => toggleFavorite(currentTrack.uri)}
              style={styles.miniIconBtn}
            >
              <Ionicons
                name={favorites[currentTrack.uri] ? 'heart' : 'heart-outline'}
                size={22}
                color={favorites[currentTrack.uri] ? accentColor : '#FFFFFF'}
              />
            </TouchableOpacity>
            <TouchableOpacity onPress={togglePlayPause} style={styles.miniIconBtn}>
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={24}
                color="#FFFFFF"
              />
            </TouchableOpacity>
          </View>

          <View style={styles.miniProgressTrack}>
            <View
              style={[
                styles.miniProgressFill,
                {
                  width: `${Math.round(progressRatio * 100)}%`,
                  backgroundColor: accentColor,
                },
              ]}
            />
          </View>
        </TouchableOpacity>
      )}

      {/* ===== BOTTOM TAB BAR ===== */}
      <View style={styles.bottomTab}>
        {[
          { key: 'Home', icon: 'home', iconOff: 'home-outline', label: 'Home' },
          { key: 'Search', icon: 'search', iconOff: 'search-outline', label: 'Search' },
          {
            key: 'Library',
            icon: 'library',
            iconOff: 'library-outline',
            label: 'Your Library',
          },
        ].map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={styles.tabItem}
              onPress={() => setActiveTab(tab.key)}
            >
              <Ionicons
                name={active ? tab.icon : tab.iconOff}
                size={23}
                color={active ? '#FFFFFF' : '#B3B3B3'}
              />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ===== FULL SCREEN NOW PLAYING ===== */}
      <Modal
        visible={isPlayerOpen && Boolean(currentTrack)}
        animationType="slide"
        onRequestClose={() => setIsPlayerOpen(false)}
      >
        <SafeAreaView style={styles.fullPlayer}>
          <View style={styles.fullHeader}>
            <TouchableOpacity onPress={() => setIsPlayerOpen(false)}>
              <Ionicons name="chevron-down" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={{ alignItems: 'center' }}>
              <Text style={styles.fullHeaderSmall}>MEMUTAR DARI KOLEKSI</Text>
              <Text style={styles.fullHeaderTitle}>PlayMusic Lokal</Text>
            </View>
            <TouchableOpacity
              onPress={() => currentTrack && setTrackMenuTarget(currentTrack)}
            >
              <Ionicons name="ellipsis-vertical" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.fullArtWrap}>
            <View style={styles.fullArt}>
              <Ionicons
                name={
                  currentTrack?.mimeType?.startsWith('video')
                    ? 'videocam-outline'
                    : 'disc-outline'
                }
                size={120}
                color={accentColor}
              />
            </View>
          </View>

          <View style={styles.fullTitleRow}>
            <View style={{ flex: 1, marginRight: 14 }}>
              <Text style={styles.fullTitle} numberOfLines={1}>
                {getDisplayName(currentTrack)}
              </Text>
              <Text style={styles.fullArtist}>
                {currentTrack?.mimeType?.startsWith('video')
                  ? 'Video • Audio Background'
                  : 'Audio Lokal'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => currentTrack && toggleFavorite(currentTrack.uri)}
            >
              <Ionicons
                name={
                  currentTrack && favorites[currentTrack.uri]
                    ? 'heart'
                    : 'heart-outline'
                }
                size={26}
                color={
                  currentTrack && favorites[currentTrack.uri]
                    ? accentColor
                    : '#FFFFFF'
                }
              />
            </TouchableOpacity>
          </View>

          <View style={styles.seekSection}>
            <View style={styles.seekBarRow}>
              {Array.from({ length: PROGRESS_SEGMENTS }).map((_, idx) => {
                const filled = idx / PROGRESS_SEGMENTS <= progressRatio;
                return (
                  <TouchableOpacity
                    key={idx}
                    style={styles.seekTouch}
                    onPress={() => seekToSegment(idx)}
                  >
                    <View
                      style={[
                        styles.seekSegment,
                        { backgroundColor: filled ? accentColor : '#535353' },
                      ]}
                    />
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.timeRow}>
              <Text style={styles.timeText}>{formatTime(status?.currentTime)}</Text>
              <Text style={styles.timeText}>{formatTime(status?.duration)}</Text>
            </View>
          </View>

          {/* Bar Kontrol Lompat -10d / +10d & Kecepatan */}
          <View style={styles.quickActionRow}>
            <TouchableOpacity
              style={styles.quickActionChip}
              onPress={() => skipSeconds(-10)}
            >
              <Ionicons name="play-back-outline" size={16} color="#FFFFFF" />
              <Text style={styles.quickActionText}>-10d</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.quickActionChip,
                playbackSpeed !== 1 && { borderColor: accentColor, borderWidth: 1 },
              ]}
              onPress={cycleSpeed}
            >
              <Text
                style={[
                  styles.quickActionText,
                  playbackSpeed !== 1 && { color: accentColor },
                ]}
              >
                {playbackSpeed}x
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickActionChip}
              onPress={() => skipSeconds(10)}
            >
              <Text style={styles.quickActionText}>+10d</Text>
              <Ionicons name="play-forward-outline" size={16} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.fullControls}>
            <TouchableOpacity onPress={() => setIsShuffle(!isShuffle)}>
              <Ionicons
                name="shuffle"
                size={24}
                color={isShuffle ? accentColor : '#B3B3B3'}
              />
            </TouchableOpacity>

            <TouchableOpacity onPress={playPrevious}>
              <Ionicons name="play-skip-back" size={34} color="#FFFFFF" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.fullPlayBtn} onPress={togglePlayPause}>
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={34}
                color="#000000"
                style={!isPlaying ? { marginLeft: 3 } : undefined}
              />
            </TouchableOpacity>

            <TouchableOpacity onPress={playNext}>
              <Ionicons name="play-skip-forward" size={34} color="#FFFFFF" />
            </TouchableOpacity>

            <TouchableOpacity onPress={() => setIsRepeat(!isRepeat)}>
              <Ionicons
                name="repeat"
                size={24}
                color={isRepeat ? accentColor : '#B3B3B3'}
              />
            </TouchableOpacity>
          </View>

          {/* Bar Bawah Full Player: Sleep Timer & Antrean */}
          <View style={styles.playerFooterRow}>
            <TouchableOpacity
              style={styles.sleepPlayerBtn}
              onPress={() => setIsSettingsOpen(true)}
            >
              <Ionicons
                name="moon-outline"
                size={16}
                color={sleepRemainingSec > 0 || sleepAfterTrack ? accentColor : '#B3B3B3'}
              />
              <Text
                style={[
                  styles.sleepPlayerText,
                  (sleepRemainingSec > 0 || sleepAfterTrack) && { color: accentColor },
                ]}
              >
                {sleepRemainingSec > 0
                  ? `Timer ${formatTime(sleepRemainingSec)}`
                  : sleepAfterTrack
                  ? 'Stop akhir lagu'
                  : 'Sleep Timer'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sleepPlayerBtn}
              onPress={() => setIsQueueOpen(true)}
            >
              <Ionicons
                name="list"
                size={18}
                color={playQueue.length > 0 ? accentColor : '#B3B3B3'}
              />
              <Text
                style={[
                  styles.sleepPlayerText,
                  playQueue.length > 0 && { color: accentColor },
                ]}
              >
                Antrean ({playQueue.length})
              </Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ===== MODAL ANTREAN PUTAR (PLAY QUEUE) ===== */}
      <Modal
        visible={isQueueOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsQueueOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '70%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Antrean Putar ({queueItems.length})</Text>
              <TouchableOpacity onPress={() => setIsQueueOpen(false)}>
                <Ionicons name="close" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {queueItems.length === 0 ? (
              <Text style={styles.emptyPlaylistNote}>
                Antrean masih kosong. Tekan tombol titik tiga (⋮) pada lagu lalu pilih "Putar Berikutnya" atau "Tambah ke Antrean".
              </Text>
            ) : (
              <ScrollView>
                {queueItems.map((item, idx) => (
                  <View key={'qitem-' + item.uri + idx} style={styles.playlistOptionRow}>
                    <Text style={{ color: '#B3B3B3', width: 22 }}>{idx + 1}.</Text>
                    <Text style={[styles.playlistOptionText, { flex: 1 }]} numberOfLines={1}>
                      {getDisplayName(item)}
                    </Text>
                    <TouchableOpacity onPress={() => removeFromQueue(item.uri)}>
                      <Ionicons name="close-circle-outline" size={20} color="#FF5C5C" />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}

            {queueItems.length > 0 && (
              <TouchableOpacity
                style={styles.cancelTimerBtn}
                onPress={() => setPlayQueue([])}
              >
                <Text style={styles.cancelTimerText}>Kosongkan Antrean</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      {/* ===== MODAL SETTINGS (TEMA, SLEEP TIMER & CEK UPDATE) ===== */}
      <Modal
        visible={isSettingsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSettingsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pengaturan</Text>
              <TouchableOpacity onPress={() => setIsSettingsOpen(false)}>
                <Ionicons name="close" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSectionLabel}>Warna Aksen / Tema</Text>
            <View style={styles.colorRow}>
              {ACCENT_OPTIONS.map((opt) => {
                const selected = accentColor === opt.color;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[
                      styles.colorDot,
                      { backgroundColor: opt.color },
                      selected && styles.colorDotSelected,
                    ]}
                    onPress={() => setAccentColor(opt.color)}
                  >
                    {selected && <Ionicons name="checkmark" size={16} color="#000000" />}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalDivider} />

            <Text style={styles.modalSectionLabel}>Sleep Timer (Mati Otomatis)</Text>
            <View style={styles.timerGrid}>
              {[
                { label: '15 mnt', min: 15 },
                { label: '30 mnt', min: 30 },
                { label: '60 mnt', min: 60 },
              ].map((t) => (
                <TouchableOpacity
                  key={t.min}
                  style={styles.timerChip}
                  onPress={() => {
                    setSleepAfterTrack(false);
                    setSleepEndTime(Date.now() + t.min * 60 * 1000);
                  }}
                >
                  <Text style={styles.timerChipText}>{t.label}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={[
                  styles.timerChip,
                  sleepAfterTrack && { backgroundColor: accentColor },
                ]}
                onPress={() => {
                  setSleepEndTime(null);
                  setSleepAfterTrack(!sleepAfterTrack);
                }}
              >
                <Text
                  style={[
                    styles.timerChipText,
                    sleepAfterTrack && { color: '#000000', fontWeight: '700' },
                  ]}
                >
                  Akhir Lagu
                </Text>
              </TouchableOpacity>
            </View>

            {(sleepRemainingSec > 0 || sleepAfterTrack) && (
              <TouchableOpacity
                style={styles.cancelTimerBtn}
                onPress={() => {
                  setSleepEndTime(null);
                  setSleepAfterTrack(false);
                }}
              >
                <Text style={styles.cancelTimerText}>
                  Matikan Timer{' '}
                  {sleepRemainingSec > 0 ? `(${formatTime(sleepRemainingSec)})` : ''}
                </Text>
              </TouchableOpacity>
            )}

            <View style={styles.modalDivider} />

            <Text style={styles.modalSectionLabel}>Pembaruan Aplikasi (EAS Update)</Text>
            <TouchableOpacity
              style={[styles.spotifyBtnFull, { backgroundColor: accentColor }]}
              onPress={checkForUpdates}
              disabled={isCheckingUpdate}
            >
              {isCheckingUpdate ? (
                <ActivityIndicator color="#000000" size="small" />
              ) : (
                <Text style={styles.spotifyBtnText}>Cek Update Sekarang</Text>
              )}
            </TouchableOpacity>
            {updateMsg !== '' && (
              <Text style={styles.updateStatusText}>{updateMsg}</Text>
            )}
          </View>
        </View>
      </Modal>

      {/* ===== MODAL BUAT PLAYLIST BARU ===== */}
      <Modal
        visible={isCreatePlaylistOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCreatePlaylistOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Buat Playlist Baru</Text>
            <TextInput
              style={styles.playlistInput}
              placeholder="Contoh: Lagu Santai, Kerja..."
              placeholderTextColor="#7A7A7A"
              value={newPlaylistName}
              onChangeText={setNewPlaylistName}
              autoFocus
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => setIsCreatePlaylistOpen(false)}
              >
                <Text style={styles.modalBtnCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.spotifyBtn, { backgroundColor: accentColor }]}
                onPress={createPlaylist}
              >
                <Text style={styles.spotifyBtnText}>Simpan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ===== MODAL RENAME JUDUL LAGU ===== */}
      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Ubah Judul Tampilan</Text>
            <Text style={[styles.emptyPlaylistNote, { marginTop: 4 }]}>
              Hanya mengubah nama di dalam aplikasi (file asli di HP tetap aman).
            </Text>
            <TextInput
              style={styles.playlistInput}
              placeholder="Masukkan judul baru..."
              placeholderTextColor="#7A7A7A"
              value={renameInput}
              onChangeText={setRenameInput}
              autoFocus
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => setRenameTarget(null)}
              >
                <Text style={styles.modalBtnCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.spotifyBtn, { backgroundColor: accentColor }]}
                onPress={saveRename}
              >
                <Text style={styles.spotifyBtnText}>Simpan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ===== MODAL MENU LAGU ===== */}
      <Modal
        visible={Boolean(trackMenuTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setTrackMenuTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { flex: 1 }]} numberOfLines={1}>
                {getDisplayName(trackMenuTarget)}
              </Text>
              <TouchableOpacity onPress={() => setTrackMenuTarget(null)}>
                <Ionicons name="close" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.playlistOptionRow}
              onPress={() => trackMenuTarget && addPlayNext(trackMenuTarget.uri)}
            >
              <Ionicons name="play-forward-circle-outline" size={22} color={accentColor} />
              <Text style={styles.playlistOptionText}>Putar Berikutnya</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.playlistOptionRow}
              onPress={() => trackMenuTarget && addToQueue(trackMenuTarget.uri)}
            >
              <Ionicons name="add-circle-outline" size={22} color="#FFFFFF" />
              <Text style={styles.playlistOptionText}>Tambahkan ke Antrean</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.playlistOptionRow}
              onPress={() => trackMenuTarget && openRenameModal(trackMenuTarget)}
            >
              <Ionicons name="create-outline" size={22} color="#FFFFFF" />
              <Text style={styles.playlistOptionText}>Ubah Judul Tampilan</Text>
            </TouchableOpacity>

            <View style={styles.modalDivider} />

            <Text style={styles.modalSectionLabel}>Masukkan ke Playlist</Text>
            {playlists.length === 0 ? (
              <Text style={styles.emptyPlaylistNote}>
                Belum ada playlist. Buat dulu di tab Your Library.
              </Text>
            ) : (
              playlists.map((pl) => {
                const inside =
                  trackMenuTarget && pl.uris.includes(trackMenuTarget.uri);
                return (
                  <TouchableOpacity
                    key={pl.id}
                    style={styles.playlistOptionRow}
                    onPress={() =>
                      trackMenuTarget &&
                      toggleTrackInPlaylist(pl.id, trackMenuTarget.uri)
                    }
                  >
                    <Ionicons
                      name={inside ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={inside ? accentColor : '#B3B3B3'}
                    />
                    <Text style={styles.playlistOptionText}>{pl.name}</Text>
                  </TouchableOpacity>
                );
              })
            )}

            <View style={styles.modalDivider} />

            <TouchableOpacity
              style={styles.deleteTrackRow}
              onPress={() => trackMenuTarget && removeTrack(trackMenuTarget.uri)}
            >
              <Ionicons name="trash-outline" size={20} color="#FF5C5C" />
              <Text style={styles.deleteTrackText}>Hapus dari Daftar Putar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <PlayMusicApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#121212' },
  screen: { flex: 1, paddingHorizontal: 16, paddingTop: 12 },

  homeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  greeting: { color: '#FFFFFF', fontSize: 24, fontWeight: '800' },
  pageTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', marginBottom: 14 },
  libraryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  addHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#282828',
    justifyContent: 'center',
    alignItems: 'center',
  },

  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E2A22',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
    gap: 8,
  },
  statusBannerText: { color: '#D0E8D7', fontSize: 12, flex: 1, lineHeight: 17 },

  pillsRow: { flexDirection: 'row', gap: 8, marginBottom: 18 },
  pill: {
    backgroundColor: '#282828',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    justifyContent: 'center',
  },
  pillText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  pillTextActive: { color: '#000000', fontWeight: '700' },

  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 22,
    gap: 8,
  },
  quickCard: {
    width: '48.6%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#282828',
    borderRadius: 6,
    overflow: 'hidden',
    height: 56,
  },
  quickThumb: {
    width: 56,
    height: 56,
    backgroundColor: '#3E3E3E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 10,
  },

  recentCard: { width: 112 },
  recentArt: {
    width: 112,
    height: 112,
    borderRadius: 8,
    backgroundColor: '#222222',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  recentTitle: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },

  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
  },
  playAllSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    gap: 4,
  },
  playAllSmallText: { color: '#000000', fontSize: 12, fontWeight: '800' },

  emptyCard: {
    backgroundColor: '#181818',
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    marginTop: 8,
  },
  emptyTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '700', marginTop: 12 },
  emptySub: {
    color: '#B3B3B3',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 18,
    lineHeight: 19,
  },
  spotifyBtn: {
    paddingVertical: 11,
    paddingHorizontal: 22,
    borderRadius: 24,
  },
  spotifyBtnFull: {
    paddingVertical: 12,
    borderRadius: 24,
    alignItems: 'center',
  },
  spotifyBtnText: { color: '#000000', fontWeight: '800', fontSize: 14 },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    paddingHorizontal: 12,
    height: 46,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    marginLeft: 10,
    fontSize: 15,
    color: '#121212',
    fontWeight: '600',
  },
  emptySearchText: {
    color: '#B3B3B3',
    textAlign: 'center',
    marginTop: 40,
    fontSize: 14,
  },

  libraryPlayBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#282828',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
  },
  sortBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  libraryActions: { flexDirection: 'row', alignItems: 'center' },
  circlePlayGreen: {
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: 'center',
    alignItems: 'center',
  },

  songRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
  },
  songThumb: {
    width: 48,
    height: 48,
    borderRadius: 6,
    backgroundColor: '#282828',
    justifyContent: 'center',
    alignItems: 'center',
  },
  songThumbVideo: { backgroundColor: '#1F2D24' },
  songInfo: { flex: 1, marginLeft: 12, marginRight: 6 },
  songTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  songMeta: { color: '#B3B3B3', fontSize: 12, marginTop: 2 },
  rowIconBtn: { padding: 6 },

  miniPlayer: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 62,
    backgroundColor: '#282828',
    borderRadius: 8,
    overflow: 'hidden',
    elevation: 10,
  },
  miniPlayerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
  },
  miniArt: {
    width: 42,
    height: 42,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniMeta: { flex: 1, marginLeft: 10 },
  miniTitle: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  miniSub: { color: '#B3B3B3', fontSize: 11, marginTop: 1 },
  miniIconBtn: { padding: 8 },
  miniProgressTrack: { height: 2, backgroundColor: '#535353', width: '100%' },
  miniProgressFill: { height: 2 },

  bottomTab: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 60,
    backgroundColor: '#121212',
    borderTopWidth: 1,
    borderTopColor: '#222222',
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  tabItem: { alignItems: 'center', justifyContent: 'center' },
  tabLabel: { color: '#B3B3B3', fontSize: 10, marginTop: 3 },
  tabLabelActive: { color: '#FFFFFF', fontWeight: '700' },

  fullPlayer: {
    flex: 1,
    backgroundColor: '#121212',
    paddingHorizontal: 22,
    justifyContent: 'space-between',
    paddingBottom: 24,
  },
  fullHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
  },
  fullHeaderSmall: { color: '#B3B3B3', fontSize: 10, letterSpacing: 1 },
  fullHeaderTitle: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', marginTop: 2 },
  fullArtWrap: { alignItems: 'center', justifyContent: 'center', flex: 1 },
  fullArt: {
    width: 260,
    height: 260,
    borderRadius: 12,
    backgroundColor: '#1E1E1E',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 12,
  },
  fullTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  fullTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  fullArtist: { color: '#B3B3B3', fontSize: 15, marginTop: 4 },

  seekSection: { marginBottom: 14 },
  seekBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 24,
  },
  seekTouch: { flex: 1, height: 24, justifyContent: 'center' },
  seekSegment: { height: 4, width: '100%' },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  timeText: { color: '#B3B3B3', fontSize: 12 },

  quickActionRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
    marginBottom: 18,
  },
  quickActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#222222',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  quickActionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },

  fullControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fullPlayBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playerFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 18,
  },
  sleepPlayerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  sleepPlayerText: { color: '#B3B3B3', fontSize: 12, fontWeight: '600' },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    backgroundColor: '#222222',
    borderRadius: 14,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  modalSectionLabel: {
    color: '#B3B3B3',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  modalDivider: { height: 1, backgroundColor: '#333333', marginVertical: 14 },

  colorRow: { flexDirection: 'row', gap: 12 },
  colorDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
  },
  colorDotSelected: { borderWidth: 2, borderColor: '#FFFFFF' },

  timerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timerChip: {
    backgroundColor: '#333333',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  timerChipText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  cancelTimerBtn: { marginTop: 10, alignItems: 'center', paddingVertical: 6 },
  cancelTimerText: { color: '#FF5C5C', fontSize: 13, fontWeight: '700' },
  updateStatusText: {
    color: '#D0E8D7',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 10,
  },
  playlistInput: {
    backgroundColor: '#121212',
    color: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginTop: 12,
    marginBottom: 16,
  },
  modalBtnRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  modalBtnCancel: { paddingVertical: 11, paddingHorizontal: 16 },
  modalBtnCancelText: { color: '#B3B3B3', fontSize: 14, fontWeight: '600' },
  emptyPlaylistNote: { color: '#B3B3B3', fontSize: 13, marginBottom: 6 },
  playlistOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },
  playlistOptionText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  deleteTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  deleteTrackText: { color: '#FF5C5C', fontSize: 14, fontWeight: '700' },
});