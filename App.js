import React, { useState, useEffect, useMemo } from 'react';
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
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';

const APP_VERSION_TAG = 'v1.2'; // Tanda sementara untuk cek EAS Update (nanti kita hapus)
const MIN_DURATION_SECONDS = 10; // Turunkan sementara ke 10 detik agar lebih banyak audio terbaca
const PROGRESS_SEGMENTS = 40;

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
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [activeTab, setActiveTab] = useState('Home'); // 'Home' | 'Search' | 'Library'
  const [libraryFilter, setLibraryFilter] = useState('All'); // 'All' | 'Liked' | 'Video'
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [isRepeat, setIsRepeat] = useState(false);
  const [favorites, setFavorites] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [scanStatus, setScanStatus] = useState('');

  const currentTrack = currentIndex >= 0 ? mediaFiles[currentIndex] : null;
  const player = useAudioPlayer(currentTrack ? { uri: currentTrack.uri } : null);
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
    });
    scanDeviceMedia();
  }, []);

  // Putar lagu & aktifkan kontrol di Notification Bar / Lock Screen
  useEffect(() => {
    if (currentTrack && player) {
      try {
        if (player.setActiveForLockScreen) {
          player.setActiveForLockScreen(
            true,
            {
              title: cleanFileName(currentTrack.name),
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
      } catch (e) {
        // Normal di Expo Go; akan aktif penuh setelah di-build menjadi APK
      }
      player.play();
    }
  }, [currentIndex, currentTrack]);

  useEffect(() => {
    if (status?.didJustFinish && mediaFiles.length > 0) {
      if (isRepeat) {
        player.seekTo(0);
        player.play();
      } else {
        playNext();
      }
    }
  }, [status?.didJustFinish]);

  // 1. SCAN OTOMATIS (Khusus Musik/Audio saja; Video dipilih manual lewat tombol +)
  const scanDeviceMedia = async () => {
    try {
      setScanStatus('Meminta izin akses audio...');
      const perm = await MediaLibrary.requestPermissionsAsync();

      if (perm.status !== 'granted') {
        setScanStatus(
          `Izin ditolak (${perm.status}). Buka Pengaturan HP -> Aplikasi -> PlayMusic -> Izin -> Musik dan audio -> Izinkan.`
        );
        return;
      }

      setScanStatus('Memindai musik di memori HP...');
      const media = await MediaLibrary.getAssetsAsync({
        mediaType: ['audio'],
        first: 500,
      });

      const totalFound = media.assets?.length || 0;
      const validAssets = (media.assets || [])
        .filter((asset) => !asset.duration || asset.duration >= MIN_DURATION_SECONDS)
        .map((asset) => ({
          uri: asset.uri,
          name: asset.filename || 'Audio tanpa nama',
          mimeType: 'audio/mpeg',
          duration: asset.duration || 0,
          source: 'auto',
        }));

      if (validAssets.length === 0) {
        setScanStatus(
          `Total terdeteksi Android: ${totalFound} file audio. Yang ≥${MIN_DURATION_SECONDS} detik: 0. Coba tekan + untuk pilih manual.`
        );
      } else {
        setScanStatus(`Ditemukan ${validAssets.length} musik dari memori HP.`);
        setMediaFiles((prev) => {
          const existingUris = new Set(prev.map((item) => item.uri));
          const newItems = validAssets.filter((item) => !existingUris.has(item.uri));
          return [...prev, ...newItems];
        });
      }
    } catch (error) {
      setScanStatus(`Error scan: ${error?.message || String(error)}`);
    }
  };

  // 2. PILIH MANUAL (Audio & Video via DocumentPicker)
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

  const playTrackByUri = (uri) => {
    const idx = mediaFiles.findIndex((m) => m.uri === uri);
    if (idx !== -1) setCurrentIndex(idx);
  };

  const removeTrack = (uri) => {
    Alert.alert('Hapus Lagu', 'Hapus lagu ini dari daftar putar?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: () => {
          setMediaFiles((prev) => {
            const idx = prev.findIndex((m) => m.uri === uri);
            const nextList = prev.filter((m) => m.uri !== uri);
            if (idx === currentIndex) {
              setCurrentIndex(-1);
              setIsPlayerOpen(false);
            } else if (idx < currentIndex) {
              setCurrentIndex((c) => c - 1);
            }
            return nextList;
          });
        },
      },
    ]);
  };

  const togglePlayPause = () => {
    if (!currentTrack || !player) return;
    if (status?.playing) {
      player.pause();
    } else {
      player.play();
    }
  };

  const playNext = () => {
    if (mediaFiles.length === 0) return;
    if (isShuffle && mediaFiles.length > 1) {
      let nextIdx = currentIndex;
      while (nextIdx === currentIndex) {
        nextIdx = Math.floor(Math.random() * mediaFiles.length);
      }
      setCurrentIndex(nextIdx);
    } else {
      setCurrentIndex((prev) => (prev + 1) % mediaFiles.length);
    }
  };

  const playPrevious = () => {
    if (mediaFiles.length === 0) return;
    if (status?.currentTime && status.currentTime > 3) {
      player.seekTo(0);
    } else {
      setCurrentIndex((prev) => (prev - 1 + mediaFiles.length) % mediaFiles.length);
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

  const likedCount = useMemo(
    () => mediaFiles.filter((m) => favorites[m.uri]).length,
    [mediaFiles, favorites]
  );

  const filteredSearch = useMemo(() => {
    if (!searchQuery.trim()) return mediaFiles;
    return mediaFiles.filter((f) =>
      f.name.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [mediaFiles, searchQuery]);

  const filteredLibrary = useMemo(() => {
    if (libraryFilter === 'Liked') return mediaFiles.filter((m) => favorites[m.uri]);
    if (libraryFilter === 'Video')
      return mediaFiles.filter((m) => m.mimeType?.startsWith('video'));
    return mediaFiles;
  }, [mediaFiles, libraryFilter, favorites]);

  const progressRatio =
    status?.duration && status.duration > 0
      ? Math.min(1, status.currentTime / status.duration)
      : 0;

  const isPlaying = Boolean(status?.playing);

  const renderSongRow = (item) => {
    const isActive = currentTrack?.uri === item.uri;
    const isVideo = item.mimeType?.startsWith('video');
    const isLiked = Boolean(favorites[item.uri]);

    return (
      <TouchableOpacity
        key={item.uri}
        style={styles.songRow}
        activeOpacity={0.7}
        onPress={() => playTrackByUri(item.uri)}
      >
        <View style={[styles.songThumb, isVideo && styles.songThumbVideo]}>
          <Ionicons
            name={isVideo ? 'videocam' : 'musical-notes'}
            size={20}
            color={isActive ? '#1DB954' : '#B3B3B3'}
          />
        </View>

        <View style={styles.songInfo}>
          <Text
            style={[styles.songTitle, isActive && styles.songTitleActive]}
            numberOfLines={1}
          >
            {cleanFileName(item.name)}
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
            color={isLiked ? '#1DB954' : '#B3B3B3'}
          />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => removeTrack(item.uri)}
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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={styles.greeting}>{getGreeting()}</Text>
              <View style={styles.versionBadge}>
                <Text style={styles.versionBadgeText}>{APP_VERSION_TAG}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={styles.addHeaderBtn} onPress={scanDeviceMedia}>
                <Ionicons name="refresh" size={19} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.addHeaderBtn} onPress={pickMedia}>
                <Ionicons name="add" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          {scanStatus !== '' && (
            <TouchableOpacity style={styles.statusBanner} onPress={scanDeviceMedia}>
              <Ionicons name="information-circle-outline" size={18} color="#1DB954" />
              <Text style={styles.statusBannerText}>{scanStatus}</Text>
            </TouchableOpacity>
          )}

          {/* Filter Pills */}
          <View style={styles.pillsRow}>
            <TouchableOpacity
              style={[styles.pill, styles.pillActive]}
              onPress={() => setActiveTab('Library')}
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
          </View>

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

            <TouchableOpacity style={styles.quickCard} onPress={pickMedia}>
              <View style={[styles.quickThumb, { backgroundColor: '#1DB954' }]}>
                <Ionicons name="folder-open" size={22} color="#000000" />
              </View>
              <Text style={styles.quickTitle} numberOfLines={1}>
                Tambah File
              </Text>
            </TouchableOpacity>

            {mediaFiles.slice(0, 4).map((item) => (
              <TouchableOpacity
                key={'q-' + item.uri}
                style={styles.quickCard}
                onPress={() => playTrackByUri(item.uri)}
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
                  {cleanFileName(item.name)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Section: Daftar Lagu */}
          <Text style={styles.sectionTitle}>Daftar Lagu ({mediaFiles.length})</Text>
          {mediaFiles.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="disc-outline" size={46} color="#1DB954" />
              <Text style={styles.emptyTitle}>Koleksi masih kosong</Text>
              <Text style={styles.emptySub}>
                Tekan tombol refresh untuk scan musik otomatis atau pilih file manual (termasuk video) dari HP.
              </Text>
              <TouchableOpacity style={styles.spotifyBtn} onPress={pickMedia}>
                <Text style={styles.spotifyBtnText}>Pilih Lagu / Video</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View>{mediaFiles.map((item) => renderSongRow(item))}</View>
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
            renderItem={({ item }) => renderSongRow(item)}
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
              <TouchableOpacity style={styles.addHeaderBtn} onPress={scanDeviceMedia}>
                <Ionicons name="refresh" size={19} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.addHeaderBtn} onPress={pickMedia}>
                <Ionicons name="add" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.pillsRow}>
            {[
              { key: 'All', label: `Semua (${mediaFiles.length})` },
              { key: 'Liked', label: `Disukai (${likedCount})` },
              { key: 'Video', label: 'Video Audio' },
            ].map((f) => {
              const active = libraryFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.pill, active && styles.pillActive]}
                  onPress={() => setLibraryFilter(f.key)}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {filteredLibrary.length > 0 && (
            <View style={styles.libraryPlayBar}>
              <Text style={styles.libraryCountText}>
                {filteredLibrary.length} lagu
              </Text>
              <View style={styles.libraryActions}>
                <TouchableOpacity
                  onPress={() => setIsShuffle(!isShuffle)}
                  style={{ marginRight: 16 }}
                >
                  <Ionicons
                    name="shuffle"
                    size={24}
                    color={isShuffle ? '#1DB954' : '#B3B3B3'}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.circlePlayGreen}
                  onPress={() => {
                    const target = isShuffle
                      ? filteredLibrary[
                          Math.floor(Math.random() * filteredLibrary.length)
                        ]
                      : filteredLibrary[0];
                    playTrackByUri(target.uri);
                  }}
                >
                  <Ionicons name="play" size={22} color="#000000" style={{ marginLeft: 2 }} />
                </TouchableOpacity>
              </View>
            </View>
          )}

          <FlatList
            data={filteredLibrary}
            keyExtractor={(item) => item.uri}
            renderItem={({ item }) => renderSongRow(item)}
            contentContainerStyle={{ paddingBottom: 155 }}
            ListEmptyComponent={
              <Text style={styles.emptySearchText}>
                Tidak ada lagu di kategori ini.
              </Text>
            }
          />
        </View>
      )}

      {/* ===== MINI PLAYER ALA SPOTIFY ===== */}
      {currentTrack && (
        <TouchableOpacity
          style={styles.miniPlayer}
          activeOpacity={0.92}
          onPress={() => setIsPlayerOpen(true)}
        >
          <View style={styles.miniPlayerTop}>
            <View style={styles.miniArt}>
              <Ionicons
                name={
                  currentTrack.mimeType?.startsWith('video')
                    ? 'videocam'
                    : 'musical-notes'
                }
                size={20}
                color="#FFFFFF"
              />
            </View>
            <View style={styles.miniMeta}>
              <Text style={styles.miniTitle} numberOfLines={1}>
                {cleanFileName(currentTrack.name)}
              </Text>
              <Text style={styles.miniSub} numberOfLines={1}>
                {currentTrack.mimeType?.startsWith('video')
                  ? 'Video • Audio Mode'
                  : 'Audio Lokal'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => toggleFavorite(currentTrack.uri)}
              style={styles.miniIconBtn}
            >
              <Ionicons
                name={favorites[currentTrack.uri] ? 'heart' : 'heart-outline'}
                size={22}
                color={favorites[currentTrack.uri] ? '#1DB954' : '#FFFFFF'}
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
                { width: `${Math.round(progressRatio * 100)}%` },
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
              onPress={() => currentTrack && removeTrack(currentTrack.uri)}
            >
              <Ionicons name="trash-outline" size={22} color="#B3B3B3" />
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
                color="#1DB954"
              />
            </View>
          </View>

          <View style={styles.fullTitleRow}>
            <View style={{ flex: 1, marginRight: 14 }}>
              <Text style={styles.fullTitle} numberOfLines={1}>
                {cleanFileName(currentTrack?.name)}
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
                    ? '#1DB954'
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
                        { backgroundColor: filled ? '#1DB954' : '#535353' },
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

          <View style={styles.fullControls}>
            <TouchableOpacity onPress={() => setIsShuffle(!isShuffle)}>
              <Ionicons
                name="shuffle"
                size={24}
                color={isShuffle ? '#1DB954' : '#B3B3B3'}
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
                color={isRepeat ? '#1DB954' : '#B3B3B3'}
              />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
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
  versionBadge: {
    backgroundColor: '#1DB954',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  versionBadgeText: {
    color: '#000000',
    fontSize: 11,
    fontWeight: '800',
  },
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
  },
  pillActive: { backgroundColor: '#1DB954' },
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

  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 12,
  },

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
    backgroundColor: '#1DB954',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24,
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
  libraryCountText: { color: '#B3B3B3', fontSize: 13, fontWeight: '600' },
  libraryActions: { flexDirection: 'row', alignItems: 'center' },
  circlePlayGreen: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#1DB954',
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
  songTitleActive: { color: '#1DB954' },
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
    backgroundColor: '#1DB954',
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniMeta: { flex: 1, marginLeft: 10 },
  miniTitle: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  miniSub: { color: '#B3B3B3', fontSize: 11, marginTop: 1 },
  miniIconBtn: { padding: 8 },
  miniProgressTrack: { height: 2, backgroundColor: '#535353', width: '100%' },
  miniProgressFill: { height: 2, backgroundColor: '#1DB954' },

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
    paddingBottom: 32,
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
    width: 280,
    height: 280,
    borderRadius: 12,
    backgroundColor: '#1E1E1E',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 12,
  },
  fullTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  fullTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  fullArtist: { color: '#B3B3B3', fontSize: 15, marginTop: 4 },

  seekSection: { marginBottom: 22 },
  seekBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 24,
  },
  seekTouch: { flex: 1, height: 24, justifyContent: 'center' },
  seekSegment: { height: 4, width: '100%' },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  timeText: { color: '#B3B3B3', fontSize: 12 },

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
});