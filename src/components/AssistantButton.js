// src/components/AssistantButton.js
// Compact entry point to the Udyogi Assistant, designed for the blue home headers.
// A round translucent button with a robot icon, a tiny "AI" badge and a soft
// pulse ring that repeats every few seconds so people notice it without it
// taking any layout space (the old banner used a whole row).
import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, Animated, Easing, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export default function AssistantButton({ onPress, style, size = 44 }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1800,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.delay(2200),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.45, 0] });

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Open Udyogi Assistant"
      style={[{ width: size, height: size }, style]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ring,
          { borderRadius: size / 2, opacity: ringOpacity, transform: [{ scale: ringScale }] },
        ]}
      />
      <View style={[styles.circle, { borderRadius: size / 2 }]}>
        <MaterialCommunityIcons name="robot-outline" size={size * 0.54} color="#FFFFFF" />
      </View>
      <View style={styles.badge}>
        <Text style={styles.badgeTxt}>AI</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  ring: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  circle: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: '#22C55E',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeTxt: { color: '#FFFFFF', fontSize: 9, fontWeight: '800', letterSpacing: 0.3 },
});