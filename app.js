(() => {
  const $ = id => document.getElementById(id);

  const fmt = n =>
    Number(n).toLocaleString("fr-FR", {
      maximumFractionDigits: 2
    });

  const fmtX = n => Number(n).toFixed(2) + "x";

  const storageKey = "crash-lab-client-id";

  let clientId = localStorage.getItem(storageKey);

  if (!clientId) {
    clientId = "cl_" + (
      crypto.randomUUID
        ? crypto.randomUUID().replaceAll("-", "")
        : Math.random().toString(36).slice(2) + Date.now()
    );

    localStorage.setItem(storageKey, clientId);
  }

  let toastTimer = null;

  function toast(message) {
    const el = $("toast");

    el.textContent = message;
    el.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 2600);
  }

  if (!window.io || !window.CRASH_LAB_SERVER_URL) {
    toast("Configuration du serveur manquante.");
    return;
  }

  const socket = io(window.CRASH_LAB_SERVER_URL, {
    transports: ["websocket", "polling"],
    auth: {
      role: "crash",
      clientId
    }
  });

  let current = null;

  function setInputUnlessFocused(id, value) {
    const el = $(id);

    if (document.activeElement !== el) {
      el.value = value;
    }
  }

  function emit(name, data) {
    if (socket.connected) {
      socket.emit(name, data);
    } else {
      toast("Connexion au serveur indisponible.");
    }
  }

  function renderAccount(a) {
    if (!a) return;

    $("balance").textContent =
      fmt(a.balance) + " crédits";

    $("wagered").textContent =
      fmt(a.totalWagered);

    $("returned").textContent =
      fmt(a.totalReturned);

    $("profit").textContent =
      (a.profit > 0 ? "+" : "") + fmt(a.profit);

    $("profit").style.color =
      a.profit >= 0 ? "#80e0b5" : "#ff9b91";

    $("winsLosses").textContent =
      `${a.wins} / ${a.losses}`;

    const bet = a.currentBet;

    $("betStatus").textContent = bet
      ? (
          bet.status === "active"
            ? "Mise engagée"
            : bet.status === "cashed_out"
              ? "Encaissée"
              : "Perdue"
        )
      : "Aucune mise";

    $("autoStatus").textContent = a.auto.enabled
      ? `Auto Bet actif · ${a.auto.roundsPlaced}${
          a.auto.maxRounds
            ? " / " + a.auto.maxRounds
            : ""
        } manche(s) engagée(s)`
      : "Auto Bet désactivé.";

    $("toggleAuto").textContent = a.auto.enabled
      ? "Désactiver Auto Bet"
      : "Activer Auto Bet";

    // Les champs restent modifiables pendant les mises à jour.
    setInputUnlessFocused("baseStake", a.auto.baseStake);
    setInputUnlessFocused("maxStake", a.auto.maxStake);
    setInputUnlessFocused("cashoutAt", a.auto.cashoutAt);
    setInputUnlessFocused("maxRounds", a.auto.maxRounds);

    $("betBtn").disabled =
      !current ||
      current.phase !== "waiting" ||
      (bet && bet.status === "active");

    $("cashBtn").disabled =
      !current ||
      current.phase !== "flying" ||
      !bet ||
      bet.status !== "active";

    $("saveAuto").disabled = !socket.connected;
    $("toggleAuto").disabled = !socket.connected;

    if (bet && bet.status === "cashed_out") {
      $("betStatus").textContent =
        `Retrait ${fmtX(bet.cashoutAt)} · +${fmt(bet.profit)} crédits`;
    }
  }

  function render(s) {
    current = s;

    $("round").textContent = "#" + s.round;

    $("phase").textContent = ({
      waiting: "PRÉPARATION",
      flying: "EN VOL",
      crashed: "CRASH"
    })[s.phase] || s.phase;

    $("multiplier").textContent =
      fmtX(s.multiplier || 1);

    $("result").textContent =
      s.phase === "crashed"
        ? "Crash à " + fmtX(s.history?.[0]?.target || s.multiplier)
        : s.phase === "flying"
          ? "En cours"
          : "En attente";

    if (s.phase === "waiting") {
      $("multiplier").textContent = "1.00x";

      $("gameMessage").textContent =
        "Préparez votre mise virtuelle avant le décollage.";

      $("plane").style.transform =
        "translate(0,0) rotate(0)";

      $("progressFill").style.width = "0%";

    } else if (s.phase === "flying") {

      $("gameMessage").textContent =
        "Le multiplicateur augmente. Encaissez avant le crash.";

      const elapsed = Math.max(
        0,
        Date.now() - s.startedAt
      );

      const progress = Math.min(
        99,
        elapsed / 18000 * 100
      );

      $("progressFill").style.width =
        progress + "%";

      $("plane").style.transform =
        `translate(${progress * 1.1}px,${-progress * 0.45}px)`;

    } else {

      $("multiplier").textContent =
        fmtX(s.history?.[0]?.target || s.multiplier);

      $("gameMessage").textContent =
        "La manche est terminée. Préparez la suivante.";

      $("plane").style.transform =
        "translate(120px,-55px) rotate(24deg)";

      $("progressFill").style.width = "100%";
    }

    renderAccount(s.account);

    const history = s.history || [];

    $("history").innerHTML = history.length
      ? history.slice(0, 12).map(x =>
          `<span class="chip">#${x.round}<b>${fmtX(x.target)}</b></span>`
        ).join("")
      : '<span class="muted">Aucune manche terminée.</span>';
  }

  // Mise manuelle.
  $("betBtn").addEventListener("click", () => {
    emit("place-bet", {
      stake: Number($("stake").value)
    });
  });

  // Encaissement manuel.
  $("cashBtn").addEventListener("click", () => {
    emit("cashout");
  });

  // Enregistrement des paramètres Auto Bet.
  $("saveAuto").addEventListener("click", () => {
    emit("configure-auto", {
      baseStake: Number($("baseStake").value),
      maxStake: Number($("maxStake").value),
      cashoutAt: Number($("cashoutAt").value),
      maxRounds: Number($("maxRounds").value)
    });
  });

  // Activation / désactivation Auto Bet.
  $("toggleAuto").addEventListener("click", () => {
    emit("toggle-auto", {
      enabled: !current?.account?.auto?.enabled
    });
  });

  // Réinitialisation du compte de démonstration.
  $("reset").addEventListener("click", () => {
    if (
      confirm(
        "Réinitialiser le solde et les statistiques de cette session de démonstration ?"
      )
    ) {
      emit("reset-demo");
    }
  });

  socket.on("connect", () => {
    toast("Connecté au serveur Crash Lab.");
    socket.emit("request-state");
  });

  socket.on("disconnect", () => {
    toast("Connexion perdue. Reconnexion automatique…");
  });

  socket.on("connect_error", () => {
    toast(
      "Impossible de joindre le serveur. Vérifiez config.js."
    );
  });

  socket.on("action-error", x => {
    toast(x.message || "Action impossible.");
  });

  socket.on("state", render);

})();
