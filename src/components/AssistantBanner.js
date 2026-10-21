// src/components/AssistantBanner.js
// Reusable entry point to the Udyogi Assistant chat.
//   variant="card"  -> white card, for light backgrounds (Help screen)
//   variant="glass" -> translucent pill, for the blue headers (Worker / Employer home)
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';

export default function AssistantBanner({ onPress, variant = 'card', style }) {
  const glass = variant === 'glass';
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={[styles.base, glass ? styles.glass : styles.card, style]}
    >
      <View style={[styles.avatar, glass ? styles.avatarGlass : styles.avatarCard]}>
        <Text style={styles.avatarEmoji}>🤖</Text>
        <View style={[styles.dot, glass && { borderColor: '#2563EB' }]} />
      </View>

      <View style={styles.textWrap}>
        <Text style={[styles.title, glass && styles.titleGlass]} numberOfLines={1}>
          Ask Udyogi Assistant
        </Text>
        <Text style={[styles.sub, glass && styles.subGlass]} numberOfLines={1}>
          Instant help in your language
        </Text>
      </View>

      <View style={[styles.arrow, glass ? styles.arrowGlass : styles.arrowCard]}>
        <Text style={[styles.arrowTxt, glass && { color: '#fff' }]}>›</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  glass: { backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)' },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarCard: { backgroundColor: '#EEF2FF' },
  avatarGlass: { backgroundColor: 'rgba(255,255,255,0.25)' },
  avatarEmoji: { fontSize: 20 },
  dot: {
    position: 'absolute', right: 0, bottom: 0, width: 11, height: 11, borderRadius: 6,
    backgroundColor: '#22C55E', borderWidth: 2, borderColor: '#fff',
  },
  textWrap: { flex: 1, marginLeft: 12 },
  title: { fontSize: 15, fontWeight: '700', color: '#111827' },
  titleGlass: { color: '#fff' },
  sub: { fontSize: 12, color: '#6B7280', marginTop: 1 },
  subGlass: { color: 'rgba(255,255,255,0.8)' },
  arrow: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  arrowCard: { backgroundColor: '#F3F4F6' },
  arrowGlass: { backgroundColor: 'rgba(255,255,255,0.22)' },
  arrowTxt: { fontSize: 20, lineHeight: 22, color: '#4B5563', fontWeight: '600' },
});
