"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import axios from "axios";
import { motion } from "motion/react";
import {
  Phone,
  IndianRupee,
  MapPin,
  Navigation,
  Clock,
  ChevronUp,
  ChevronDown,
  KeyRound,
  Loader2,
  CheckCircle2,
  XCircle,
  Play,
  Pause,
  FastForward,
} from "lucide-react";
import Nav from "@/components/Nav";
import RideChat from "@/components/RideChat";
import CompletedScreen from "@/components/CompletedScreen";
import { getSocket } from "@/lib/socket";
import { haversineMeters, resampleRoute } from "@/lib/routeUtils";

const LiveRideMap = dynamic(() => import("@/components/LiveRideMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full min-h-[360px] bg-zinc-900 animate-pulse" />
  ),
});

interface ActiveBooking {
  _id: string;
  pickupAddress: string;
  dropAddress: string;
  pickupLocation: { coordinates: [number, number] };
  dropLocation: { coordinates: [number, number] };
  fare: number;
  partnerAmount?: number;
  bookingStatus: string;
  paymentStatus: string;
  cancellationReason?: string;
  userMobileNumber: string;
  user?: { name: string; email?: string };
  vehicle?: { type: string; number: string; vehicleModel: string };
}

export default function PartnerActiveRidePage() {
  const [booking, setBooking] = useState<ActiveBooking | null>(null);
  const [loading, setLoading] = useState(true);
  const [driverCoords, setDriverCoords] = useState<{
    lat: number;
    lon: number;
  } | null>(null);
  const [etaInfo, setEtaInfo] = useState({ km: 0, min: 0 });
  const [otpSentStage, setOtpSentStage] = useState<"pickup" | "drop" | null>(
    null
  );
  const [otpInput, setOtpInput] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mobileExpanded, setMobileExpanded] = useState(true);
  const [activeRoute, setActiveRoute] = useState<{
    phase: "confirmed" | "started";
    coords: [number, number][];
    km: number;
    min: number;
  } | null>(null);
  const [autoDrive, setAutoDrive] = useState(true);
  const autoDriveRef = useRef(true);

  useEffect(() => {
    autoDriveRef.current = autoDrive;
  }, [autoDrive]);

  useEffect(() => {
    let cancelled = false;
    axios
      .get("/api/partner/active-ride")
      .then(({ data }) => {
        if (cancelled) return;
        setBooking(data.booking || null);
        if (data.booking) {
          const [pLon, pLat] = data.booking.pickupLocation.coordinates;
          if (data.booking.bookingStatus === "confirmed") {
            setDriverCoords((prev) => prev || { lat: pLat + 0.0055, lon: pLon - 0.0045 });
          } else {
            setDriverCoords((prev) => prev || { lat: pLat, lon: pLon });
          }
        }
      })
      .catch(() => {
        if (!cancelled) setBooking(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!booking?._id || booking.bookingStatus === "completed") return;

    const socket = getSocket();
    socket.emit("join-ride", booking._id);

    const onCancelBooking = (data?: { reason?: string }) => {
      setBooking((prev) =>
        prev
          ? {
              ...prev,
              bookingStatus: "cancelled",
              cancellationReason: data?.reason,
            }
          : null
      );
    };

    socket.on("cancel-booking", onCancelBooking);
    socket.on("ride-cancelled", onCancelBooking);

    let watchId: number | null = null;
    if (typeof navigator !== "undefined" && "geolocation" in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          // Only stream browser/DevTools Sensors GPS when user switches out of Auto-Drive mode
          if (autoDriveRef.current) return;

          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          setDriverCoords({ lat, lon });
          socket.emit("driver-location-update", {
            bookingId: booking._id,
            latitude: lat,
            longitude: lon,
          });
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      );
    }

    return () => {
      socket.off("cancel-booking", onCancelBooking);
      socket.off("ride-cancelled", onCancelBooking);
      if (
        watchId !== null &&
        typeof navigator !== "undefined" &&
        "geolocation" in navigator
      ) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [booking?._id, booking?.bookingStatus]);

  const handleRouteUpdate = useCallback((km: number, min: number) => {
    setEtaInfo({ km, min });
  }, []);

  const handleRouteLoaded = useCallback(
    (
      coords: [number, number][],
      distanceKm: number,
      etaMinutes: number,
      phase: "confirmed" | "started"
    ) => {
      if (coords && coords.length >= 2) {
        if (autoDriveRef.current) {
          setDriverCoords({ lat: coords[0][0], lon: coords[0][1] });
        }
        setActiveRoute({ phase, coords, km: distanceKm, min: etaMinutes });
        setEtaInfo({ km: distanceKm, min: etaMinutes });
      }
    },
    []
  );

  // Smooth Auto-Drive along loaded OSRM/Geoapify road route and stream to Customer
  useEffect(() => {
    if (!booking?._id || !autoDrive) return;
    if (booking.bookingStatus !== "confirmed" && booking.bookingStatus !== "started") {
      return;
    }

    const expectedPhase =
      booking.bookingStatus === "started" ? "started" : "confirmed";
    if (!activeRoute || activeRoute.phase !== expectedPhase || activeRoute.coords.length < 2) {
      return;
    }

    const waypoints = resampleRoute(
      activeRoute.coords,
      expectedPhase === "started" ? 40 : 34
    );
    const totalSteps = waypoints.length;
    const baseKm = activeRoute.km || 1.5;
    const baseMin = activeRoute.min || 4;
    const socket = getSocket();

    let currentIndex = 0;

    const interval = setInterval(() => {
      if (!autoDriveRef.current) {
        clearInterval(interval);
        return;
      }

      currentIndex++;
      if (currentIndex >= totalSteps) {
        const endPt = waypoints[totalSteps - 1];
        setDriverCoords({ lat: endPt[0], lon: endPt[1] });
        setEtaInfo({ km: 0, min: 0 });
        socket.emit("driver-location-update", {
          bookingId: booking._id,
          latitude: endPt[0],
          longitude: endPt[1],
        });
        clearInterval(interval);
        return;
      }

      const point = waypoints[currentIndex];
      setDriverCoords({ lat: point[0], lon: point[1] });
      socket.emit("driver-location-update", {
        bookingId: booking._id,
        latitude: point[0],
        longitude: point[1],
      });

      const progress = currentIndex / (totalSteps - 1);
      const remaining = Math.max(0, 1 - progress);
      setEtaInfo({
        km: Number((baseKm * remaining).toFixed(1)),
        min: Math.max(1, Math.round(baseMin * remaining)),
      });
    }, 550);

    return () => clearInterval(interval);
  }, [booking?._id, booking?.bookingStatus, activeRoute, autoDrive]);

  const handleSendPickupOtp = async () => {
    if (!booking) return;
    setError("");
    setNotice("");
    setActionLoading(true);
    try {
      await axios.post(`/api/partner/ride/${booking._id}/send-pickup-otp`);
      setOtpSentStage("pickup");
      setOtpInput("");
      setNotice("4-digit Pickup OTP emailed to customer.");
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.message || "Failed to send Pickup OTP");
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyPickupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    setError("");
    setActionLoading(true);
    try {
      const { data } = await axios.post(
        `/api/partner/ride/${booking._id}/verify-pickup-otp`,
        { otp: otpInput }
      );
      if (autoDriveRef.current && booking.pickupLocation?.coordinates?.length === 2) {
        const [pLon, pLat] = booking.pickupLocation.coordinates;
        setDriverCoords({ lat: pLat, lon: pLon });
        getSocket().emit("driver-location-update", {
          bookingId: booking._id,
          latitude: pLat,
          longitude: pLon,
        });
      }
      setActiveRoute(null);
      setBooking((prev) =>
        prev ? { ...prev, bookingStatus: data.booking.bookingStatus } : prev
      );
      setOtpSentStage(null);
      setOtpInput("");
      setNotice("Trip started! Follow route to drop location.");
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.message || "Invalid Pickup OTP");
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleSendDropOtp = async () => {
    if (!booking) return;
    setError("");
    setNotice("");
    setActionLoading(true);
    try {
      await axios.post(`/api/partner/ride/${booking._id}/send-drop-otp`);
      setOtpSentStage("drop");
      setOtpInput("");
      setNotice("4-digit Drop OTP emailed to customer.");
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.message || "Failed to send Drop OTP");
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyDropOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    setError("");
    setActionLoading(true);
    try {
      const { data } = await axios.post(
        `/api/partner/ride/${booking._id}/verify-drop-otp`,
        { otp: otpInput }
      );
      setBooking((prev) =>
        prev
          ? {
              ...prev,
              bookingStatus: data.booking.bookingStatus,
              paymentStatus: data.booking.paymentStatus,
              partnerAmount: data.booking.partnerAmount,
            }
          : prev
      );
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.message || "Invalid Drop OTP");
      }
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#d2d0ca] text-[#262b29] flex items-center justify-center">
        <Nav />
        <Loader2 className="h-8 w-8 animate-spin text-[#5c7c6d]" />
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="min-h-screen bg-[#d2d0ca] text-[#262b29]">
        <Nav />
        <div className="mx-auto max-w-lg px-4 pt-36 text-center space-y-3">
          <h1 className="text-2xl font-extrabold text-[#262b29]">No Active Ride</h1>
          <p className="text-sm text-[#555b57]">
            Accept a pending request and wait for customer confirmation to start
            an active ride.
          </p>
        </div>
      </div>
    );
  }

  if (booking.bookingStatus === "cancelled") {
    return (
      <div className="min-h-screen bg-[#d2d0ca] text-[#262b29] flex flex-col">
        <Nav />
        <main className="flex-1 mx-auto max-w-lg px-4 pt-36 text-center space-y-4">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-3xl bg-[#3a2321] text-[#f0a197] border border-[#f0a197]/30 shadow-lg">
            <XCircle className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-extrabold text-[#262b29]">
            Ride Cancelled by Rider
          </h1>
          <p className="text-sm text-[#555b57]">
            The customer has cancelled this ride booking. You are free to take new ride requests.
          </p>
          {booking.cancellationReason && (
            <div className="rounded-2xl bg-[#3a2321] text-[#f0a197] border border-[#f0a197]/30 p-3 text-xs font-semibold">
              Reason: &ldquo;{booking.cancellationReason}&rdquo;
            </div>
          )}
          <div className="pt-3">
            <Link
              href="/partner/pending-requests"
              className="inline-flex items-center gap-2 rounded-2xl clay-sage px-5 py-2.5 text-sm font-bold text-white transition hover:scale-105"
            >
              View New Requests
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (booking.bookingStatus === "completed") {
    return (
      <div className="min-h-screen bg-[#d2d0ca] text-[#262b29]">
        <Nav />
        <div className="pt-20">
          <CompletedScreen
            role="driver"
            pickupAddress={booking.pickupAddress}
            dropAddress={booking.dropAddress}
            fare={booking.fare}
            partnerAmount={booking.partnerAmount}
          />
        </div>
      </div>
    );
  }

  const [pickupLon, pickupLat] = booking.pickupLocation.coordinates;
  const [dropLon, dropLat] = booking.dropLocation.coordinates;
  const currentLat = driverCoords?.lat ?? pickupLat;
  const currentLon = driverCoords?.lon ?? pickupLon;

  const distToPickupMeters = haversineMeters(
    [currentLat, currentLon],
    [pickupLat, pickupLon]
  );
  const isAtPickup =
    booking.bookingStatus === "confirmed" && distToPickupMeters <= 90;

  const distToDropMeters = haversineMeters(
    [currentLat, currentLon],
    [dropLat, dropLon]
  );
  const isAtDrop =
    booking.bookingStatus === "started" && distToDropMeters <= 90;

  const handleSkipToPickup = () => {
    setDriverCoords({ lat: pickupLat, lon: pickupLon });
    setEtaInfo({ km: 0, min: 0 });
    getSocket().emit("driver-location-update", {
      bookingId: booking._id,
      latitude: pickupLat,
      longitude: pickupLon,
    });
  };

  const handleSkipToDrop = () => {
    setDriverCoords({ lat: dropLat, lon: dropLon });
    setEtaInfo({ km: 0, min: 0 });
    getSocket().emit("driver-location-update", {
      bookingId: booking._id,
      latitude: dropLat,
      longitude: dropLon,
    });
  };

  const PanelContent = (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 rounded-full clay-pale-sage px-3 py-1 text-xs font-bold uppercase">
              {booking.bookingStatus === "confirmed"
                ? isAtPickup
                  ? "Arrived at Pickup ✓"
                  : "Heading to Pickup"
                : isAtDrop
                  ? "Arrived at Drop ✓"
                  : "Trip in Progress"}
            </span>
            <button
              type="button"
              onClick={() => setAutoDrive((v) => !v)}
              title="Toggle between Auto-Drive along route and Chrome DevTools Sensors / Live GPS"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                autoDrive
                  ? "clay-sage"
                  : "clay-pill text-[#555b57]"
              }`}
            >
              {autoDrive ? (
                <>
                  <Pause className="h-3 w-3" /> Auto-Drive ON
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" /> Sensors GPS Mode
                </>
              )}
            </button>
          </div>
          <h2 className="text-xl font-extrabold text-[#262b29] mt-2">
            {booking.user?.name || "Customer"}
          </h2>
        </div>

        <a
          href={`tel:${booking.userMobileNumber}`}
          className="inline-flex items-center gap-2 rounded-2xl clay-sage px-4 py-2.5 text-xs font-bold transition"
        >
          <Phone className="h-4 w-4" />
          Call
        </a>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl clay-well p-3">
          <p className="text-[11px] font-semibold text-[#555b57] flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-[#5c7c6d]" />
            Live ETA
          </p>
          <p className="text-base font-extrabold text-[#262b29] mt-0.5">
            {etaInfo.min > 0 ? `${etaInfo.min} min (${etaInfo.km} km)` : "Calculating..."}
          </p>
        </div>
        <div className="rounded-2xl clay-well p-3">
          <p className="text-[11px] font-semibold text-[#555b57] flex items-center gap-1">
            <IndianRupee className="h-3.5 w-3.5 text-[#5c7c6d]" />
            Fare ({booking.paymentStatus.toUpperCase()})
          </p>
          <p className="text-base font-extrabold text-[#262b29] mt-0.5">
            ₹{booking.fare}
          </p>
        </div>
      </div>

      <div className="rounded-2xl clay-well p-3.5 space-y-2 text-xs">
        {booking.bookingStatus === "confirmed" && (
          <div className="flex items-start gap-2">
            <MapPin className="h-4 w-4 text-[#5c7c6d] shrink-0 mt-0.5" />
            <div>
              <p className="text-[#666c68]">Pickup</p>
              <p className="text-[#262b29] font-medium">{booking.pickupAddress}</p>
            </div>
          </div>
        )}
        <div className="flex items-start gap-2">
          <Navigation className="h-4 w-4 text-[#687c85] shrink-0 mt-0.5" />
          <div>
            <p className="text-[#666c68]">Drop</p>
            <p className="text-[#262b29] font-medium">{booking.dropAddress}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-[#c4685e]/40 bg-[#eed8d5] px-3 py-2 text-xs font-medium text-[#8a3f37]">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#7e978b]/40 bg-[#d7e2da] px-3 py-2 text-xs font-medium text-[#3b5748]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* OTP Verification Flow */}
      {booking.bookingStatus === "confirmed" && !isAtPickup && (
        <div className="rounded-2xl clay-well border border-[#c3c0b7] p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#262b29] flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500 animate-ping" />
              Drive to Customer Pickup First
            </span>
            <span className="font-mono text-[11px] font-bold text-[#5c7c6d]">
              {Math.round(distToPickupMeters)}m away
            </span>
          </div>
          <p className="text-[11px] text-[#555b57]">
            Reach the customer&apos;s pickup location before asking for their Pickup OTP to start the trip.
          </p>
          <button
            type="button"
            onClick={handleSkipToPickup}
            className="w-full rounded-xl clay-pill px-3 py-2 text-xs font-bold text-[#262b29] flex items-center justify-center gap-1.5 hover:scale-[1.01] transition cursor-pointer"
          >
            <FastForward className="h-3.5 w-3.5 text-[#5c7c6d]" />
            Skip to Customer Pickup Point
          </button>
        </div>
      )}

      {booking.bookingStatus === "confirmed" && isAtPickup && (
        <form onSubmit={handleVerifyPickupOtp} className="space-y-2.5">
          <div className="rounded-xl bg-[#d7e2da] border border-[#5c7c6d]/40 px-3 py-2 text-[11px] font-bold text-[#3b5748] flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            At Customer Pickup Point! Collect 4-digit OTP from customer to start trip.
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <KeyRound className="absolute left-3 top-3 h-4 w-4 text-[#666c68]" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                required
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                placeholder="4-digit Pickup OTP"
                className="w-full rounded-xl clay-well clay-focus pl-9 pr-3 py-2.5 text-sm text-[#262b29] font-mono font-bold tracking-wider"
              />
            </div>
            <button
              type="submit"
              disabled={actionLoading || otpInput.length !== 4}
              className="rounded-xl clay-sage px-4 py-2.5 text-xs font-bold cursor-pointer transition hover:scale-105 active:scale-95 disabled:opacity-50"
            >
              {actionLoading ? "Verifying..." : "Verify & Start"}
            </button>
          </div>
          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={handleSendPickupOtp}
              disabled={actionLoading}
              className="text-[#555b57] hover:text-[#262b29] underline cursor-pointer"
            >
              I Have Arrived / Resend OTP
            </button>
            <span className="text-[11px] text-[#666c68]">Ask customer for their 4-digit PIN</span>
          </div>
        </form>
      )}

      {booking.bookingStatus === "started" && !isAtDrop && (
        <div className="rounded-2xl clay-well border border-[#c3c0b7] p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#262b29] flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping" />
              Driving to Drop Location
            </span>
            <span className="font-mono text-[11px] font-bold text-[#5c7c6d]">
              {Math.round(distToDropMeters)}m away
            </span>
          </div>
          <p className="text-[11px] text-[#555b57]">
            Reach the customer&apos;s drop location to unlock Drop OTP completion.
          </p>
          <button
            type="button"
            onClick={handleSkipToDrop}
            className="w-full rounded-xl clay-pill px-3 py-2 text-xs font-bold text-[#262b29] flex items-center justify-center gap-1.5 hover:scale-[1.01] transition cursor-pointer"
          >
            <FastForward className="h-3.5 w-3.5 text-[#5c7c6d]" />
            Skip to Drop Location
          </button>
        </div>
      )}

      {booking.bookingStatus === "started" && isAtDrop && (
        <form onSubmit={handleVerifyDropOtp} className="space-y-2.5">
          <div className="rounded-xl bg-[#d7e2da] border border-[#5c7c6d]/40 px-3 py-2 text-[11px] font-bold text-[#3b5748] flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            Arrived at Drop Location! Collect 4-digit Drop OTP from customer to complete ride.
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <KeyRound className="absolute left-3 top-3 h-4 w-4 text-[#666c68]" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                required
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                placeholder="4-digit Drop OTP"
                className="w-full rounded-xl clay-well clay-focus pl-9 pr-3 py-2.5 text-sm text-[#262b29] font-mono font-bold tracking-wider"
              />
            </div>
            <button
              type="submit"
              disabled={actionLoading || otpInput.length !== 4}
              className="rounded-xl clay-sage px-4 py-2.5 text-xs font-bold cursor-pointer transition hover:scale-105 active:scale-95 disabled:opacity-50"
            >
              {actionLoading ? "Verifying..." : "Complete Ride"}
            </button>
          </div>
          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={handleSendDropOtp}
              disabled={actionLoading}
              className="text-[#555b57] hover:text-[#262b29] underline cursor-pointer"
            >
              Send Drop OTP to Customer
            </button>
            <span className="text-[11px] text-[#666c68]">Ask customer for Drop PIN</span>
          </div>
        </form>
      )}

      <RideChat
        bookingId={booking._id}
        role="driver"
        disabled={booking.bookingStatus !== "confirmed"}
      />
    </div>
  );

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#d2d0ca] text-[#262b29] relative">
      <Nav />

      <div className="h-full w-full lg:grid lg:grid-cols-12">
        {/* Desktop Side Panel */}
        <aside className="hidden lg:block lg:col-span-4 h-full overflow-y-auto bg-[#eceae3] border-r border-[#c3c0b7] px-6 pb-6 pt-24">
          {PanelContent}
        </aside>

        {/* Map Canvas */}
        <div className="h-full w-full lg:col-span-8 relative">
          <LiveRideMap
            bookingStatus={booking.bookingStatus}
            driverLat={currentLat}
            driverLon={currentLon}
            pickupLat={pickupLat}
            pickupLon={pickupLon}
            dropLat={dropLat}
            dropLon={dropLon}
            pickupAddress={booking.pickupAddress}
            dropAddress={booking.dropAddress}
            onRouteUpdate={handleRouteUpdate}
            onRouteLoaded={handleRouteLoaded}
          />
        </div>
      </div>

      {/* Mobile Expandable Spring Bottom Sheet */}
      <motion.div
        initial={false}
        animate={{ y: mobileExpanded ? 0 : "calc(100% - 76px)" }}
        transition={{ type: "spring", damping: 28, stiffness: 280 }}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-[500] max-h-[80vh] overflow-y-auto rounded-t-3xl clay-card p-5"
      >
        <button
          onClick={() => setMobileExpanded((e) => !e)}
          className="w-full flex items-center justify-center gap-2 pb-3 text-xs font-bold text-[#555b57]"
        >
          {mobileExpanded ? (
            <>
              <ChevronDown className="h-4 w-4" /> Collapse Ride Panel
            </>
          ) : (
            <>
              <ChevronUp className="h-4 w-4" /> Expand Ride Panel
            </>
          )}
        </button>
        {PanelContent}
      </motion.div>
    </div>
  );
}
