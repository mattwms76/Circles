import type { TranslatedCatalog } from "../../types";

/**
 * Spanish (es) catalog for Circles.
 * Missing keys fall back automatically to the English source catalog (lib/i18n/catalog/en).
 */
export const es = {
  account: {
    movingToAdultSpace: "Pasando al Espacio adulto",
    graduationLoadError: "No pudimos cargar esto",
    graduationUpcoming:
      "El {birthday} pasas al Espacio adulto. El Espacio adolescente se cierra para ti entonces, junto con tus seguimientos, mensajes y publicaciones de adolescente.",
    graduationChooseCircles:
      "Por cada círculo que posees, elige si quieres empezar una versión adulta nueva. Solo se conservan el nombre, la descripción y la privacidad. Los miembros no se mueven y no se les avisa.",
    graduationChoicesOpenSoon:
      "Podrás elegir en la semana anterior a tu cumpleaños.",
    noCirclesToMove: "No hay círculos que mover",
    youDontOwnTeenSpaceCircles:
      "No posees ningún círculo del Espacio adolescente.",
    graduationChoiceMove:
      "Se creará una versión adulta nueva después de tu cumpleaños.",
    graduationChoiceLeave: "Este círculo se queda en el Espacio adolescente.",
    graduationChoiceNone:
      "Aún no hay elección. Se queda en el Espacio adolescente salvo que elijas moverlo.",
    moveIt: "Moverlo",
    moveCircleToAdultSpace: "Mover {name} al Espacio adulto",
    leaveIt: "Dejarlo",
    leaveCircleInTeenSpace: "Dejar {name} en el Espacio adolescente",
    graduationMoving: {
      one: "Feliz cumpleaños. Elegiste llevar {count} círculo contigo. Cada uno empieza de cero en el Espacio adulto, y tú como propietario.",
      other:
        "Feliz cumpleaños. Elegiste llevar {count} círculos contigo. Cada uno empieza de cero en el Espacio adulto, y tú como propietario.",
    },
    createMyAdultCircles: "Crear mis círculos adultos",
    nothingToDo: "Nada que hacer",
    yourAdultCirclesAreReady: "Tus círculos adultos están listos.",
    nothingWaitingForYou: "No hay nada esperándote aquí.",
    graduationBannerMovingTitle: "Tus círculos están listos para moverse",
    graduationBannerUpcomingTitle:
      "El Espacio adolescente se cierra en tu cumpleaños",
    graduationBannerMovingBody:
      "Crea en el Espacio adulto los círculos que elegiste.",
    graduationBannerUpcomingBody: "Elige qué pasa con los círculos que posees.",
    graduationBannerLabel: "{title}. {body}",
    emailConfirmation: "Confirmación de correo",
    thisConfirmationLinkIsInvalidOr:
      "Este enlace de confirmación no es válido o ha caducado",
    enterYourEmailAddressToRequest:
      "Introduce tu correo electrónico para solicitar un enlace de confirmación nuevo.",
    signInToCircles: "Inicia sesión en Circles",
    checkingYourSignIn: "Comprobando tu inicio de sesión…",
    youreAlreadySignedIn: "Ya tienes la sesión iniciada.",
    finishSigningIn: "Termina de iniciar sesión.",
    youCanReturnToYourPeople: "Puedes volver con tu gente y tus círculos.",
    yourEmailLinkHasOpenedSign:
      "Se ha abierto tu enlace de correo. Inicia sesión con tu correo y contraseña para continuar. Si el enlace ha caducado, vuelve a la creación de cuenta para solicitar una confirmación nueva.",
    checkingYourCirclesSignIn: "Comprobando tu inicio de sesión en Circles…",
    weCouldntConfirmYourSignIn: "No pudimos confirmar tu inicio de sesión",
    checkYourConnectionThenTryAgain:
      "Comprueba tu conexión e inténtalo de nuevo antes de añadir un método de inicio de sesión por correo.",
    backToProfile: "Volver al perfil",
    signInRequired: "Inicio de sesión requerido",
    signInWithEmailAccountsCreated:
      "Inicia sesión con correo. Las cuentas creadas antes del inicio por correo necesitan que un operador asocie un correo antes de poder volver.",
    backToSignIn: "Volver al inicio de sesión",
    resetPassword: "Restablecer contraseña",
    passwordResetLinksOpenInA:
      "Los enlaces de restablecimiento de contraseña se abren en un navegador web. Abre el enlace de tu correo en el navegador para elegir una contraseña nueva y vuelve aquí para iniciar sesión.",
    signInWithYourNewPassword: "Inicia sesión con tu nueva contraseña",
    thisResetLinkIsInvalidOr:
      "Este enlace de restablecimiento no es válido o ha caducado",
    enterYourEmailAddressToRequest2:
      "Introduce tu correo electrónico para solicitar un enlace nuevo.",
    chooseANewPasswordYoullSign:
      "Elige una contraseña nueva. Volverás a iniciar sesión después de actualizarla.",
    newPassword: "Nueva contraseña",
    newPassword2: "NUEVA CONTRASEÑA",
    confirmNewPassword: "Confirmar nueva contraseña",
    confirmNewPassword2: "CONFIRMAR NUEVA CONTRASEÑA",
    updatePassword: "Actualizar contraseña",
    yourPrivateAccountDataWasntShown:
      "No se mostraron los datos privados de tu cuenta. Comprueba tu conexión e inténtalo de nuevo.",
    signInToManageYourAccount:
      "Inicia sesión para gestionar la seguridad de tu cuenta.",
    accountSecurity: "Cuenta y seguridad",
    weCouldntLoadAccountSecurity:
      "No pudimos cargar la seguridad de la cuenta.",
    checkYourConnectionAndTryAgain:
      "Comprueba tu conexión e inténtalo de nuevo. Aún puedes cerrar sesión en todos los dispositivos abajo.",
    accountSecurityIsUnavailable:
      "La seguridad de la cuenta no está disponible.",
    refreshToLoadSecurityForThe:
      "Actualiza para cargar la seguridad de la cuenta con la que iniciaste sesión.",
    signInMethod: "Método de inicio de sesión",
    emailSignInIsLinkedTo:
      "El inicio de sesión por correo está vinculado a tu cuenta de Circles.",
    emailSignInIsNotLinked:
      "El inicio de sesión por correo no está vinculado a tu cuenta de Circles.",
    noAccountEmailIsStored: "No hay ningún correo de cuenta guardado.",
    connectEmailSignIn: "Conectar correo electrónico",
    emailAuthenticationIsUnavailableRightNow:
      "La autenticación por correo no está disponible ahora. Inténtalo más tarde.",
    signOutOfAllDevices: "Cerrar sesión en todos los dispositivos",
    endEveryCirclesSessionForThis:
      "Termina todas las sesiones de Circles de esta cuenta, incluido este dispositivo.",
    signOutOnEveryDeviceYoull:
      "¿Cerrar sesión en todos los dispositivos? Tendrás que volver a iniciar sesión para continuar.",
    confirmSignOutOfAllDevices:
      "Confirmar cierre de sesión en todos los dispositivos",
    weCouldntSignOutOfAll:
      "No pudimos cerrar sesión en todos los dispositivos. Inténtalo de nuevo. Si aparece la recuperación del cierre de sesión seguro, termínala antes de continuar.",
    forYourSecurityYoullBeAsked:
      "Por tu seguridad, se te pedirá que vuelvas a iniciar sesión después de {EMAIL_AUTH_SESSION_LIFETIME_HOURS} horas.",
    changePassword: "Cambiar contraseña",
    emailSignInAddress: "Correo de inicio de sesión",
    currentPassword: "Contraseña actual",
    currentPassword2: "CONTRASEÑA ACTUAL",
    yourData: "Tus datos",
    downloadACopyOfWhatCircles:
      "Descarga una copia de lo que Circles guarda sobre ti, o elimina tu cuenta.",
    downloadMyData: "Descargar mis datos",
    deleteMyAccount: "Eliminar mi cuenta",
    confirmToDelete: "Confirmar para eliminar",
    yourPasswordOrYourAccountEmail: "Tu contraseña, o el correo de tu cuenta",
    deleteMyAccountNow: "Eliminar mi cuenta ahora",
    enterYourCurrentPassword: "Introduce tu contraseña actual.",
    yourCurrentPasswordIsTooLong: "Tu contraseña actual es demasiado larga.",
    yourDataIsReady: "Tus datos están listos.",
    weCouldntPrepareYourDataTry:
      "No pudimos preparar tus datos. Inténtalo de nuevo.",
    deleteYourAccount: "¿Eliminar tu cuenta?",
    yourProfilePostsCommentsMessagesFollows:
      "Tu perfil, publicaciones, comentarios, mensajes, seguimientos y fotos se eliminarán de forma permanente. Los círculos que posees pasan a otro miembro, o se eliminan si eres el único en ellos.",
    continue: "Continuar",
    yourAccountHasBeenDeleted: "Tu cuenta ha sido eliminada.",
    weCouldntDeleteYourAccountTry:
      "No pudimos eliminar tu cuenta. Inténtalo de nuevo.",
    twoFactorAuthentication: "Autenticación en dos pasos",
    protectSignInWithAnAuthenticator:
      "Protege el inicio de sesión con una app autenticadora. Los códigos se renuevan cada 30 segundos.",
    authenticatorEnabled: "La app autenticadora está activada.",
    authenticatorDisabled: "La app autenticadora no está configurada.",
    authenticatorPending:
      "Inscripción iniciada. Introduce un código de tu autenticador para terminar.",
    weCouldntLoadTwoFactor: "No pudimos cargar la autenticación en dos pasos.",
    setUpAuthenticator: "Configurar autenticador",
    finishAuthenticatorSetup: "Terminar configuración del autenticador",
    addThisSecretToYourAuthenticator:
      "Añade este secreto a tu app autenticadora, o usa el enlace otpauth de abajo.",
    copySecret: "Copiar secreto",
    copyOtpauthLink: "Copiar enlace otpauth",
    authenticatorCode: "Código del autenticador",
    authenticatorCode2: "CÓDIGO DE 6 DÍGITOS",
    enterThe6DigitCode:
      "Introduce el código de 6 dígitos de tu app autenticadora.",
    verifyAndEnable: "Verificar y activar",
    disableAuthenticator: "Desactivar autenticador",
    enterACodeToDisable:
      "Introduce un código actual del autenticador para desactivar la autenticación en dos pasos.",
    confirmDisableAuthenticator: "Confirmar desactivación",
    cancelDisable: "Mantener autenticador activado",
    weCouldntStartAuthenticatorSetup:
      "No pudimos iniciar la configuración del autenticador. Inténtalo de nuevo.",
    weCouldntVerifyThatCode:
      "No pudimos verificar ese código. Inténtalo de nuevo.",
    weCouldntDisableAuthenticator:
      "No pudimos desactivar el autenticador. Inténtalo de nuevo.",
    secretCopied: "Secreto copiado.",
    otpauthCopied: "Enlace otpauth copiado.",
    couldntCopy: "No se pudo copiar. Inténtalo de nuevo.",
    enterAValid6DigitCode: "Introduce un código válido de 6 dígitos.",
  },
  activity: {
    phoneNotifications: "Notificaciones del teléfono",
    phoneNotificationsExplain:
      "Recibe un aviso en el teléfono por respuestas, aprobaciones de unión y mensajes. Solo pediremos permiso al teléfono cuando actives esto.",
    phoneNotificationsOn:
      "Las notificaciones están activadas en este teléfono.",
    phoneNotificationsBlocked:
      "Las notificaciones de Circles están desactivadas en los ajustes del teléfono. Puedes volver a activarlas allí.",
    turnOnPhoneNotifications: "Activar notificaciones del teléfono",
    openPhoneSettings: "Abrir ajustes del teléfono",
    weCouldntEnablePhoneNotifications:
      "No pudimos activar las notificaciones del teléfono. Inténtalo de nuevo.",
    moderationUpdate: "Actualización de moderación",
    yourAppealIsWithTheCircles:
      "Tu apelación está con los moderadores del círculo.",
    yourAppealWasReviewedAndThe:
      "Tu apelación se revisó y la eliminación se mantiene.",
    yourAppealWasReviewedAndThe2:
      "Tu apelación se revisó y la eliminación se anuló. Tu publicación vuelve a ser visible.",
    removedPostHeldUntil:
      "En espera hasta el {date}. Puedes apelar hasta entonces.",
    removedPostAppealWindowClosed:
      "La ventana de apelación se cerró el {date}. La publicación se eliminará de forma permanente.",
    removedPostHeldForAppeal:
      "Tu publicación está en espera hasta que se decida tu apelación.",
    removedPostPermanentlyDeleted:
      "Esta publicación se eliminó de forma permanente al final de su espera de 90 días.",
    aModeratorRemovedYourPostFrom:
      "Un moderador eliminó tu publicación de este círculo. Puedes apelar una vez; otro moderador la revisa.",
    whyShouldThisRemovalBeReconsidered:
      "¿Por qué debería reconsiderarse esta eliminación?",
    sendingAppeal: "Enviando apelación…",
    appealThisRemoval: "Apelar esta eliminación",
    weCouldntSendYourAppealPlease:
      "No pudimos enviar tu apelación. Inténtalo de nuevo.",
    weCouldntOpenThisUpdate: "No pudimos abrir esta novedad.",
    thisUpdateIsNoLongerAvailable: "Esta novedad ya no está disponible.",
    itMayHaveBeenRemovedOr:
      "Puede haberse eliminado o tu acceso puede haber cambiado.",
    update: "NOVEDAD",
    heresWhatsNew: "Esto es lo nuevo",
    marking: "Marcando…",
    markedRead: "Marcada como leída",
    markAsRead: "Marcar como leída",
    yourCircleUpdate: "Novedad de tu círculo",
    openTheCircleToSeeWhats: "Abre el círculo para ver qué está pasando ahora.",
    openCircle: "Abrir círculo",
    weCouldntConfirmYourSignIn:
      "No pudimos confirmar tu inicio de sesión. Inténtalo de nuevo.",
    weCouldntCheckYourSignIn: "No pudimos comprobar tu inicio de sesión.",
    checkYourConnectionThenTryAgain:
      "Comprueba tu conexión e inténtalo de nuevo antes de abrir esta novedad.",
    updatesAreWaitingForYou: "Hay novedades esperándote.",
    signInToSafelyOpenYour:
      "Inicia sesión para abrir tu Actividad con seguridad.",
    thisUpdateLinkIsntValid: "Este enlace de novedad no es válido.",
    openUpdatesToSeeWhatsNew:
      "Abre Novedades para ver qué hay de nuevo en tus círculos.",
    openUpdates: "Abrir Novedades",
    markRead: "Marcar leída",
    opensTheCurrentUpdateDestination: "Abre el destino de la novedad actual.",
    yourActivity: "TU ACTIVIDAD",
    updates: "Novedades",
    updatePreferences: "Preferencias de novedades",
    preferences: "Preferencias",
    aQuietPlaceForNewMoments:
      "Un lugar tranquilo para momentos nuevos en torno a tus círculos.",
    weCouldntLoadYourUpdates: "No pudimos cargar tus Novedades.",
    nothingNewYet: "Aún no hay nada nuevo.",
    whenSomeoneCommentsOnOneOf:
      "Cuando alguien comente uno de tus momentos o apruebe una solicitud de círculo, aparecerá aquí.",
    weCouldntCheckUnreadUpdatesMark:
      "No pudimos comprobar las novedades sin leer. Marcar todo como leído no está disponible hasta que se actualice.",
    tryCheckingUnreadUpdatesAgain: "Volver a comprobar novedades sin leer",
    markingUpdates: "Marcando novedades…",
    markAllRead: "Marcar todo como leído",
    showMoreUpdates: "Mostrar más novedades",
    youreAllCaughtUp: "Estás al día.",
    checkYourConnectionThenTryAgain2:
      "Comprueba tu conexión e inténtalo de nuevo antes de abrir Novedades.",
    signInToSeeActivityAround:
      "Inicia sesión para ver la actividad en torno a tus momentos y solicitudes de círculo.",
    chooseYourUpdatesAfterSigningIn:
      "Elige tus Novedades después de iniciar sesión.",
    signInToDecideWhichFuture:
      "Inicia sesión para decidir qué actividad futura pertenece a tu bandeja.",
    checkYourConnectionThenTryAgain3:
      "Comprueba tu conexión e inténtalo de nuevo antes de cambiar las preferencias de novedades.",
    backToUpdates: "Volver a Novedades",
    makeUpdatesFitTheWayYou:
      "Haz que las Novedades encajen con cómo quieres seguir tus círculos.",
    checkingYourUpdatePreferences: "Comprobando tus preferencias de novedades…",
    weCouldntLoadUpdatePreferences:
      "No pudimos cargar las preferencias de novedades.",
    chooseWhatsNew: "Elige qué es nuevo",
    theseChoicesAffectFutureUpdatesAnything:
      "Estas elecciones afectan a las Novedades futuras. Lo que ya está en tu bandeja se queda.",
    commentsOnYourMoments: "Comentarios en tus momentos",
    showAnUpdateWhenSomeoneComments:
      "Mostrar una novedad cuando alguien comente uno de tus momentos.",
    membershipApprovals: "Aprobaciones de membresía",
    showAnUpdateWhenACircle:
      "Mostrar una novedad cuando un círculo apruebe tu solicitud de membresía.",
    checkingUpdatePreferences: "Comprobando preferencias de novedades…",
    muteUpdatesFromThisCircle: "Silenciar Novedades de este círculo",
    mutingChangesFutureUpdatesFromThis:
      "Silenciar cambia las novedades futuras de este círculo. No quita los elementos existentes de la bandeja.",
    updateMarkedAsRead: "Novedad marcada como leída.",
    weCouldntMarkThisUpdateAs:
      "No pudimos marcar esta novedad como leída. Inténtalo de nuevo.",
    openUpdate: "Abrir novedad: {context}",
    markUpdateAsRead: "Marcar novedad como leída: {context}",
    weCouldntMarkThatUpdateAs:
      "No pudimos marcar esa novedad como leída. Inténtalo de nuevo.",
    allUpdatesMarkedAsRead: "Todas las novedades marcadas como leídas.",
    weCouldntMarkThoseUpdatesAs:
      "No pudimos marcar esas novedades como leídas. Inténtalo de nuevo.",
    inCircle: "En {circleName}",
    unreadState: "sin leer",
    openUpdatesUnread: "Abrir Novedades, {unreadCount} sin leer",
    weCouldntSaveThatPreferencePlease:
      "No pudimos guardar esa preferencia. Inténtalo de nuevo.",
    updatePreferencesSaved: "Preferencias de novedades guardadas.",
    updatePreferencesAreUnavailableTryAgain:
      "Las preferencias de novedades no están disponibles. Inténtalo de nuevo.",
    commentedOnYourMoment: "{actorName} comentó tu momento.",
    someoneCommentedOnYourMoment: "Alguien comentó tu momento.",
    openToSeeTheMoment: "Abre para ver el momento.",
    aModeratorRemovedYourPost: "Un moderador eliminó tu publicación.",
    inOpenToAppeal: "En {circleName}. Abre para apelar.",
    openToAppeal: "Abre para apelar.",
    anAuthorAppealedARemoval: "Un autor apeló una eliminación.",
    inOpenTheModerationWorkspaceTo:
      "En {circleName}. Abre el espacio de moderación para revisar.",
    openTheModerationWorkspaceToReview:
      "Abre el espacio de moderación para revisar.",
    yourAppealWasDecided: "Se decidió tu apelación.",
    inOpenToSeeTheOutcome: "En {circleName}. Abre para ver el resultado.",
    openToSeeTheOutcome: "Abre para ver el resultado.",
    someoneAskedToJoin: "{actorName} pidió unirse a {circleName}.",
    someoneAskedToJoinThisCircle: "{actorName} pidió unirse a este círculo.",
    aMemberAskedToJoin: "Un miembro pidió unirse a este círculo.",
    openManageToReview: "Abre Gestionar para revisar la solicitud.",
    yourRequestToJoinWasApproved:
      "Tu solicitud para unirte a {circleName} fue aprobada.",
    yourMembershipRequestWasApproved: "Tu solicitud de membresía fue aprobada.",
    approvedBy: "Aprobado por {actorName}",
    openToVisitTheCircle: "Abre para visitar el círculo.",
    wantsToMessageYou: "{actorName} quiere enviarte un mensaje.",
    someoneWantsToMessageYou: "Alguien quiere enviarte un mensaje.",
    openToSeeTheirProfileAndRespond: "Abre para ver su perfil y responder.",
    acceptedYourMessageRequest: "{actorName} aceptó tu solicitud de mensaje.",
    yourMessageRequestWasAccepted: "Tu solicitud de mensaje fue aceptada.",
    openTheConversation: "Abrir la conversación.",
    caseHistory: "Historial del caso",
    yourAppeal: "Tu apelación",
    openConversation: "Abrir conversación",
    openProfile: "Abrir perfil",
    messageRequestUpdate: "Solicitud de mensaje",
  },
  ageGate: {
    weCouldntCheckYourAccount: "No pudimos comprobar tu cuenta",
    circlesIsntAvailableYet: "Circles aún no está disponible",
    accountSuspended: "Cuenta suspendida",
    checkingYourAge: "Comprobando tu edad",
    wereConfirmingYourAgeYoullBe:
      "Estamos confirmando tu edad. Podrás usar Circles cuando terminemos.",
    whatsYourDateOfBirth: "¿Cuál es tu fecha de nacimiento?",
    circlesHasATeenSpaceFor:
      "Circles tiene un Espacio adolescente para quienes tienen 16 y 17 años, y un Espacio adulto para mayores de 18. Nunca se mezclan. No podrás cambiar esto después, así que introdúcela correctamente. Se mantiene privada y nunca aparece en tu perfil.",
    dateOfBirthYyyyMmDd: "Fecha de nacimiento (AAAA-MM-DD)",
    underMinimumAge: "Circles es solo para personas de 16 años o más.",
    accountSuspendedMessage:
      "Esta cuenta ha sido suspendida por incumplir las normas de Circles.",
    teenSpaceLabel: "Espacio adolescente (16–17)",
    adultSpaceLabel: "Espacio adulto (18+)",
    dobFormat: "Introduce tu fecha de nacimiento como AAAA-MM-DD.",
    dobFuture: "La fecha de nacimiento no puede ser futura.",
    dobYear: "Revisa el año de tu fecha de nacimiento.",
    youllJoin: "Te unirás a {value}.",
    continue: "Continuar",
    signOut: "Cerrar sesión",
    checkAgain: "Comprobar de nuevo",
  },
  announcements: {
    dismiss: "Descartar",
    dismissAnnouncement: "Descartar anuncio",
  },
  auth: {
    actionWithCooldown: "{action} ({seconds}s)",
    signInProblem: "Problema al iniciar sesión",
    signedIn: "Sesión iniciada",
    secureSignIn: "Inicio de sesión seguro",
    completingSecureSignIn: "Completando inicio de sesión seguro…",
    signedInOpeningYourCircles: "Sesión iniciada. Abriendo tus círculos…",
    authenticationFailed: "Autenticación fallida",
    backToCircles: "Volver a Circles",
    closeSignIn: "Cerrar inicio de sesión",
    signInToCircles: "Inicia sesión en Circles",
    newHereContinueWithACircles:
      "¿Nuevo aquí? Continúa con una cuenta de Circles para empezar.",
    continueWithCirclesAccount: "Continuar con cuenta de Circles",
    or: "o",
    secureSignOutRecovery: "Recuperación del cierre de sesión seguro",
    signOutNeedsYourAttention: "El cierre de sesión necesita tu atención",
    retryingSecureSignOut: "Reintentando cierre de sesión seguro…",
    retrySecureSignOut: "Reintentar cierre de sesión seguro",
    resendConfirmationEmailS:
      "Reenviar correo de confirmación ({secondsRemaining}s)",
    resendConfirmationEmail: "Reenviar correo de confirmación",
    emailSignInDidntLoad: "El inicio de sesión por correo no cargó.",
    tryEmailAgain: "Probar el correo de nuevo",
    retryEmailSignInAvailability:
      "Reintentar disponibilidad del inicio por correo",
    closeEmailSignIn: "Cerrar inicio de sesión por correo",
    createCredentialsConfirmTheEmailThen:
      "Crea las credenciales, confirma el correo y vuelve aquí para añadirlas a tu cuenta de Circles.",
    useAnEmailAddressYouveAlready:
      "Usa un correo electrónico que ya hayas confirmado.",
    makeYourCirclesAccountWellEmail:
      "Crea tu cuenta de Circles. Te enviaremos un enlace de confirmación por correo.",
    wellEmailYouALinkTo:
      "Te enviaremos un enlace por correo para elegir una contraseña nueva.",
    useYourEmailAndPasswordTo:
      "Usa tu correo y contraseña para continuar en Circles.",
    checkingEmailSignIn: "Comprobando inicio de sesión por correo…",
    checkYourEmail: "Revisa tu correo",
    ifCredentialsCanBeCreatedFor:
      "Si se pueden crear credenciales para esta dirección, revisa tu correo para confirmarlas. Luego vuelve a esta pantalla y verifica la contraseña confirmada para añadir el inicio por correo. Tu sesión de Circles permanece iniciada.",
    ifAnAccountCanBeCreated:
      "Si se puede crear una cuenta para esta dirección, revisa tu correo para confirmarla. Luego vuelve aquí para iniciar sesión.",
    backToAddEmailSignIn: "Volver a añadir inicio por correo",
    backToSignIn: "Volver al inicio de sesión",
    backToEmailSignIn: "Volver al inicio de sesión por correo",
    anEmailAddressAloneCannotLink:
      "Un correo solo no puede vincular una cuenta. Verifica esta contraseña para tu sesión actual de Circles y confirma primero el correo.",
    emailAddress: "Correo electrónico",
    youExampleCom: "tu@ejemplo.com",
    password: "Contraseña",
    password2: "CONTRASEÑA",
    useAtLeast8CharactersYoull:
      "Usa al menos 8 caracteres. Confirmarás tu correo antes de iniciar sesión.",
    working: "Trabajando…",
    resendResetLinkS:
      "Reenviar enlace de restablecimiento ({secondsRemaining}s)",
    resendResetLink: "Reenviar enlace de restablecimiento",
    forgotPassword: "¿Olvidaste la contraseña?",
    createEmailCredentials: "Crear credenciales de correo",
    createAnAccountWithEmail: "Crear una cuenta con correo",
    createAnAccount: "Crear una cuenta",
    alreadyHaveConfirmedCredentialsAddEmail:
      "¿Ya tienes credenciales confirmadas? Añadir inicio por correo",
    alreadyHaveAnAccountSignIn: "¿Ya tienes una cuenta? Iniciar sesión",
    connectExistingCirclesAccount: "Conectar cuenta de Circles existente",
    haveAnExistingCirclesAccountLink:
      "¿Tienes una cuenta de Circles existente? Vincúlala al correo",
    forYourPrivacyThisMessageDoesnt:
      "Por tu privacidad, este mensaje no confirma si existe una cuenta.",
    yourModerationAccessNeedsConfirmation:
      "Tu acceso de moderación necesita confirmación.",
    yourReviewerNoteWasClearedRefresh:
      "Se borró tu nota de revisor. Actualiza tus permisos actuales antes de hacer otra acción.",
    signInWasCancelledYouCan:
      "Se canceló el inicio de sesión. Puedes volver a Circles e intentarlo de nuevo.",
    signInIsTemporarilyUnavailablePlease:
      "El inicio de sesión no está disponible temporalmente. Inténtalo de nuevo en breve.",
    thisSignInLinkIsNo:
      "Este enlace de inicio de sesión ya no es válido. Vuelve a Circles e inténtalo de nuevo.",
    weCouldntReachSecureSignIn:
      "No pudimos alcanzar el inicio de sesión seguro. Comprueba tu conexión e inténtalo de nuevo.",
    weCouldntCompleteThatSignIn:
      "No pudimos completar ese inicio de sesión. Vuelve a Circles e inténtalo de nuevo.",
    weCouldntConfirmTheNewSecure:
      "No pudimos confirmar la nueva sesión segura. Inténtalo de nuevo.",
    thisDeviceCouldNotClearThe:
      "{base} Este dispositivo no pudo limpiar el inicio de sesión incompleto. Cierra y vuelve a abrir Circles antes de intentarlo de nuevo.",
    thisDeviceWasClearedButSecure:
      "{base} Este dispositivo se limpió, pero no se pudo confirmar el cierre de sesión seguro. Intenta iniciar sesión de nuevo en breve.",
    thisSignInLinkIsNo2:
      "Este enlace de inicio de sesión ya no es compatible. Vuelve a Circles y empieza el inicio de sesión de nuevo.",
    thisSignInLinkIsMissing:
      "A este enlace de inicio de sesión le falta información. Vuelve a Circles e inténtalo de nuevo.",
    thisSignInRequestHasExpired:
      "Esta solicitud de inicio de sesión ha caducado. Inténtalo de nuevo.",
    resetYourPassword: "Restablece tu contraseña",
    addEmailSignIn: "Añadir inicio de sesión por correo",
    createYourAccount: "Crea tu cuenta",
    signInWithEmail: "Iniciar sesión con correo",
    sendResetLink: "Enviar enlace de restablecimiento",
    verifyAndAddEmail: "Verificar y añadir correo",
    createAccount: "Crear cuenta",
    weCouldntLoadEmailSignIn:
      "No pudimos cargar el inicio de sesión por correo",
    weCouldntCheckEmailSignIn:
      "No pudimos comprobar el inicio de sesión por correo ahora. Comprueba tu conexión e inténtalo de nuevo.",
    emailSignInIsntReadyYet: "El inicio de sesión por correo aún no está listo",
    emailSignInIsntSwitchedOn:
      "El inicio de sesión por correo aún no está activado. Inténtalo más tarde.",
    emailSignInIsntAvailable:
      "El inicio de sesión por correo no está disponible",
    youCantSignInWithEmail:
      "Aún no puedes iniciar sesión con correo aquí. Inténtalo más tarde.",
    weCouldntConfirmYourSignIn:
      "No pudimos confirmar tu inicio de sesión. Comprueba tu conexión e inténtalo de nuevo.",
    sendANewResetLink: "Enviar un enlace de restablecimiento nuevo",
    secureSignOutIsStillIn: "El cierre de sesión seguro sigue en curso.",
    weCouldntConfirmYourSignIn2:
      "No pudimos confirmar tu inicio de sesión. Comprueba tu conexión e inténtalo de nuevo.",
    secureSignOutRecoveryIsStill:
      "Aún se requiere la recuperación del cierre de sesión seguro. Reintenta el cierre de sesión seguro antes de continuar.",
    remoteSessionRevocationMustBeRetried:
      "Se debe reintentar la revocación remota de la sesión antes de poder confirmarla.",
    localCredentialCleanupMustBeRechecked:
      "Se debe volver a comprobar la limpieza local de credenciales durante el reintento del cierre de sesión seguro.",
    privateImageCacheCleanupMustBe:
      "Se debe volver a comprobar la limpieza de la caché de imágenes privadas durante el reintento del cierre de sesión seguro.",
    protectedNavigationResetMustBeRechecked:
      "Se debe volver a comprobar el reinicio de la navegación protegida durante el reintento del cierre de sesión seguro.",
    theIncompleteSignOutRecoveryMarker:
      "No se pudo comprobar o persistir el marcador de recuperación del cierre de sesión incompleto.",
    anIncompleteSecureSignOutRecovery:
      "Se encontró un marcador incompleto de recuperación del cierre de sesión seguro en este dispositivo.",
    secureSignOutStoppedBeforeCleanup:
      "El cierre de sesión seguro se detuvo antes de poder confirmar la limpieza. Reintenta el cierre de sesión seguro antes de continuar.",
    remoteSessionRevocationCouldNotBe:
      "No se pudo confirmar la revocación remota de la sesión.",
    localCredentialCleanupCouldNotBe:
      "No se pudo confirmar la limpieza local de credenciales.",
    privateImageCacheCleanupCouldNot:
      "No se pudo confirmar la limpieza de la caché de imágenes privadas.",
    protectedNavigationResetCouldNotBe:
      "No se pudo confirmar el reinicio de la navegación protegida.",
    credentialAdmissionRemainsClosedUntilSecure:
      "La admisión de credenciales permanece cerrada hasta que tenga éxito la recuperación del cierre de sesión seguro.",
    weCouldntCompleteThisRequestPlease:
      "No pudimos completar esta solicitud. Inténtalo de nuevo.",
    wereCheckingYourSignInPlease:
      "Estamos comprobando tu inicio de sesión. Inténtalo de nuevo cuando termine.",
    localCredentialCleanupCouldNotBe2:
      "No se pudo completar la limpieza local de credenciales.",
    localCredentialCleanupWasNotReported:
      "No se informó de la limpieza local de credenciales.",
    browserProfileDataCouldNotBe:
      "No se pudieron borrar los datos del perfil del navegador.",
    browserProfileDataWasClearedAnd:
      "Se borraron los datos del perfil del navegador y el servidor confirmó el cierre de sesión de cookies.",
    browserProfileDataWasClearedBut:
      "Se borraron los datos del perfil del navegador, pero la cookie de sesión HttpOnly solo la puede borrar un cierre de sesión confirmado del servidor.",
    thisDeviceCouldNotRemoveIts:
      "Este dispositivo no pudo eliminar su credencial nativa segura.",
    thisDeviceRemovedItsSecureCredential:
      "Este dispositivo eliminó su credencial segura, pero no pudo borrar los datos de perfil en caché.",
    thisDeviceRemovedItsSecureCredential2:
      "Este dispositivo eliminó su credencial segura y los datos de perfil en caché.",
    privateImageCacheCleanupCompleted:
      "Se completó la limpieza de la caché de imágenes privadas.",
    privateImageCacheCleanupCouldNot2:
      "No se pudo completar la limpieza de la caché de imágenes privadas.",
    privateImageCacheCleanupWasNot:
      "No se solicitó la limpieza de la caché de imágenes privadas.",
    protectedNavigationWasReset: "Se reinició la navegación protegida.",
    protectedNavigationCouldNotBeReset:
      "No se pudo reiniciar la navegación protegida.",
    protectedNavigationResetWasNotRequested:
      "No se solicitó el reinicio de la navegación protegida.",
    credentialAdmissionMarkerWasNotRequested:
      "No se solicitó el marcador de admisión de credenciales.",
    theIncompleteSignOutRecoveryMarker2:
      "No se pudo persistir el marcador de recuperación del cierre de sesión incompleto.",
    credentialAdmissionReopenedAfterConfirmedSecure:
      "La admisión de credenciales se reabrió tras un cierre de sesión seguro confirmado.",
    secureSignOutCompletedItsOther:
      "El cierre de sesión seguro completó sus otros pasos, pero no se pudo eliminar el marcador de recuperación.",
    credentialAdmissionRemainsClosedUntilSecure2:
      "La admisión de credenciales permanece cerrada hasta que se confirme la limpieza del cierre de sesión seguro.",
    secureSignOutCompleted: "Cierre de sesión seguro completado.",
    secureSignOutIsIncompleteThis:
      "El cierre de sesión seguro está incompleto. La cookie de sesión HttpOnly de este navegador no se puede borrar en local hasta que el servidor confirme el cierre de sesión. Reintenta el cierre de sesión seguro.",
    secureSignOutIsIncompleteThe:
      "El cierre de sesión seguro está incompleto. El servidor no pudo confirmar la revocación y este dispositivo no pudo eliminar su credencial segura. Reintenta el cierre de sesión seguro antes de continuar.",
    secureSignOutIsIncompleteBecause:
      "El cierre de sesión seguro está incompleto porque falló la limpieza local de credenciales. Reintenta el cierre de sesión seguro antes de continuar.",
    secureSignOutIsIncompleteBecause2:
      "El cierre de sesión seguro está incompleto porque falló la limpieza de la caché de imágenes privadas. Reintenta el cierre de sesión seguro antes de continuar.",
    secureSignOutIsIncompleteBecause3:
      "El cierre de sesión seguro está incompleto porque no se pudo reiniciar la navegación protegida. Reintenta el cierre de sesión seguro antes de continuar.",
    secureSignOutIsIncompleteBecause4:
      "El cierre de sesión seguro está incompleto porque no se pudo confirmar su marcador de recuperación. Reintenta el cierre de sesión seguro antes de continuar.",
    secureSignOutCouldNotBe:
      "No se pudo confirmar el cierre de sesión seguro. Reintenta el cierre de sesión seguro antes de continuar.",
    remoteSessionRevocationWasConfirmed:
      "Se confirmó la revocación remota de la sesión.",
    secureSignOutCouldNotBe2:
      "No se pudo completar el cierre de sesión seguro.",
    emailSignInIsUnavailableRight:
      "El inicio de sesión por correo no está disponible ahora. Inténtalo de nuevo.",
    weCouldntCompleteSignInPlease:
      "No pudimos completar el inicio de sesión. Inténtalo de nuevo.",
    weCouldntCreateThatAccountPlease:
      "No pudimos crear esa cuenta. Inténtalo de nuevo.",
    enterAValidEmailAddress: "Introduce un correo electrónico válido.",
    thisVerifiedEmailMustBeConnected:
      "Este correo verificado debe conectarse a tu cuenta de Circles existente. Con esa cuenta iniciada, abre Perfil → Conectar correo electrónico.",
    emailOrPasswordIsIncorrectOr:
      "El correo o la contraseña son incorrectos, o el inicio de sesión no está disponible. Inténtalo de nuevo.",
    emailAuthenticationIsUnavailablePleaseTry:
      "La autenticación por correo no está disponible. Inténtalo de nuevo.",
    useAtLeast8CharactersFor: "Usa al menos 8 caracteres para tu contraseña.",
    tooManyAttemptsPleaseWaitAnd:
      "Demasiados intentos. Espera e inténtalo más tarde.",
    accountEmailsAreUnavailableRightNow:
      "Los correos de cuenta no están disponibles ahora. Inténtalo más tarde.",
    enterYourEmailAddressAndPassword:
      "Introduce tu correo electrónico y contraseña para continuar.",
    yourPasswordIsTooLong: "Tu contraseña es demasiado larga.",
    ifAnAccountExistsForThat:
      "Si existe una cuenta para ese correo, hemos enviado un enlace para restablecer tu contraseña.",
    ifConfirmationIsNeededForThat:
      "Si se necesita confirmación para ese correo, hemos enviado un enlace de confirmación.",
    passwordUpdatedSignInWithYour:
      "Contraseña actualizada. Inicia sesión con tu nueva contraseña.",
    passwordChangedSignInWithYour:
      "Contraseña cambiada. Inicia sesión con tu nueva contraseña.",
    weCouldntEndAllExistingSessions:
      "No pudimos terminar todas las sesiones existentes. Inicia sesión y usa «Cerrar sesión en todos los dispositivos» en Cuenta y seguridad.",
    emailOrCurrentPasswordIsIncorrect:
      "El correo o la contraseña actual son incorrectos. Inténtalo de nuevo.",
    confirmYourEmailBeforeSigningIn:
      "Confirma tu correo antes de iniciar sesión. Puedes solicitar un enlace de confirmación nuevo abajo.",
    thisRequestCouldNotBeAccepted:
      "No se pudo aceptar esta solicitud. Inténtalo de nuevo.",
    thisVerifiedEmailMustBeConnected2:
      "Este correo verificado debe conectarse a tu cuenta de Circles existente. Abre Cuenta y seguridad → Conectar correo electrónico.",
    emailAuthenticationIsUnavailableRightNow:
      "La autenticación por correo no está disponible ahora. Inténtalo más tarde.",
    chooseAStrongerPasswordWithAt:
      "Elige una contraseña más segura con al menos 8 caracteres.",
    chooseAPasswordDifferentFromYour:
      "Elige una contraseña distinta de tu contraseña actual.",
    signInAgainBeforeChangingYour:
      "Vuelve a iniciar sesión antes de cambiar la seguridad de tu cuenta.",
    newAccountRegistrationIsClosedRight:
      "El registro de cuentas nuevas está cerrado ahora. Las cuentas existentes aún pueden iniciar sesión.",
    thisResetLinkIsInvalidOr:
      "Este enlace de restablecimiento no es válido o ha caducado. Solicita un enlace nuevo abajo.",
    emailSignInIsNotLinked:
      "El inicio de sesión por correo no está vinculado a esta cuenta de Circles. Conecta primero el inicio por correo.",
    useAtLeastCharactersForYour:
      "Usa al menos {EMAIL_AUTH_MIN_PASSWORD_LENGTH} caracteres para tu contraseña.",
    yourPasswordsDontMatch: "Tus contraseñas no coinciden.",
    signOutOfAllDevicesWas:
      "No se confirmó el cierre de sesión en todos los dispositivos.",
  },
  categories: {
    all: "Todo",
    lifestyle: "Estilo de vida",
    outdoors: "Aire libre",
    design: "Diseño",
    photography: "Fotografía",
    fitness: "Fitness",
    music: "Música",
    food: "Comida",
    travel: "Viajes",
    books: "Libros",
    gaming: "Videojuegos",
    technology: "Tecnología",
    art: "Arte",
  },
  chat: {
    attachmentPreview: "Adjunto",
    directMessageName: "Mensaje directo",
    muteNotifications: "Silenciar notificaciones de este chat",
    unmuteNotifications: "Reactivar notificaciones de este chat",
    muteFailed:
      "No se pudieron cambiar las notificaciones. Inténtalo de nuevo.",
    newMessages: "Mensajes nuevos ↓",
    savedWillSendWhenYoureBack:
      "Estás sin conexión. Tu mensaje está guardado y se enviará cuando vuelvas a estar en línea.",
    someoneIsTyping: "Escribiendo…",
    fewPeopleAreTyping: "Varias personas están escribiendo…",
    keepTheConversationGoing: "SIGUE LA CONVERSACIÓN",
    aLittleHello: "Un pequeño saludo.",
    findSomeoneToMessage: "Encuentra a alguien a quien escribir",
    theBestConnectionsHappenOneConversation:
      "Las mejores conexiones ocurren una conversación a la vez.",
    findAConversation: "Encontrar una conversación",
    searchConversations: "Buscar conversaciones",
    noMessagesYet: "Aún no hay mensajes.",
    checkingYourSignIn: "Comprobando tu inicio de sesión…",
    weCouldntConfirmYourSignIn:
      "No pudimos confirmar tu inicio de sesión. Inténtalo de nuevo.",
    yourInboxIsWaiting: "Tu bandeja te espera.",
    checkYourConnectionThenTryThe:
      "Comprueba tu conexión y vuelve a intentar la comprobación de inicio de sesión.",
    yourConversationsLiveHere: "Tus conversaciones viven aquí.",
    signInToMessageYourPeople:
      "Inicia sesión para escribir a tu gente y chatear con tus círculos.",
    couldntOpenYourInboxTryAgain:
      "No se pudo abrir tu bandeja. Inténtalo de nuevo.",
    yourInboxIsUnavailableRightNow: "Tu bandeja no está disponible ahora.",
    noAccessibleConversationsOnThisPage:
      "No hay conversaciones accesibles en esta página.",
    conversationsMayHaveChangedContinueTo:
      "Las conversaciones pueden haber cambiado. Continúa a una página anterior o vuelve a las conversaciones más recientes.",
    newestConversations: "Conversaciones más recientes",
    noConversationsMatchYourFilters:
      "Ninguna conversación coincide con tus filtros.",
    tryADifferentSearchOrClear:
      "Prueba otra búsqueda, o borra la búsqueda y los filtros para ver todas las conversaciones.",
    clearSearchAndFilters: "Borrar búsqueda y filtros",
    itStartsWithAHello: "Empieza con un hola.",
    messageACreatorFromTheirProfile:
      "Escribe a un creador desde su perfil, o abre el chat de un círculo al que te hayas unido.",
    findYourPeople: "Encuentra a tu gente",
    previousPage: "Página anterior",
    olderConversations: "Conversaciones anteriores",
    thisConversationLinkIsInvalid: "Este enlace de conversación no es válido.",
    openAConversationFromYourInbox: "Abre una conversación desde tu bandeja.",
    backToInbox: "Volver a la bandeja",
    videoAttachmentLoading: "Cargando adjunto de video",
    videoAttachment: "Adjunto de video",
    selectedVideoAttachment: "Adjunto de video seleccionado",
    selectedPhotoAttachment: "Adjunto de foto seleccionado",
    readyToShare: "Listo para compartir",
    aVideo: "un video",
    aPhoto: "una foto",
    removeSelectedAttachment: "Quitar adjunto seleccionado",
    deliveryIsUnconfirmedRetrySendsThis:
      "La entrega no está confirmada. Reintentar envía el mismo mensaje y adjunto sin crear uno nuevo.",
    attachPhotoOrVideo: "Adjuntar foto o video",
    saySomethingKind: "Di algo amable…",
    messageText: "Texto del mensaje",
    retryMessageDelivery: "Reintentar entrega del mensaje",
    sendMessage: "Enviar mensaje",
    hideFullConversationName:
      "Ocultar nombre completo de la conversación: {name}",
    showFullConversationName:
      "Mostrar nombre completo de la conversación: {name}",
    yourConversation: "Tu conversación",
    privateConversation: "Conversación privada",
    hideFullName: "Ocultar nombre completo",
    showFullName: "Mostrar nombre completo",
    fullConversationName2: "NOMBRE COMPLETO DE LA CONVERSACIÓN",
    yourConversationIsWaiting: "Tu conversación te espera.",
    yourConversationsArePrivate: "Tus conversaciones son privadas.",
    signInToOpenThisConversation: "Inicia sesión para abrir esta conversación.",
    yourSignInNeedsAnotherCheck:
      "Tu inicio de sesión necesita otra comprobación.",
    tryAgainBeforeOpeningThisConversation:
      "Inténtalo de nuevo antes de abrir esta conversación.",
    thisConversationIsUnavailable: "Esta conversación no está disponible.",
    youNoLongerHaveAccessTo: "Ya no tienes acceso a esta conversación.",
    goodConversationsStartWithKindness:
      "LAS BUENAS CONVERSACIONES EMPIEZAN CON AMABILIDAD",
    loadEarlierMessages: "Cargar mensajes anteriores",
    loadingEarlierMessages: "Cargando mensajes anteriores…",
    retryLoadingEarlierMessages: "Reintentar cargar mensajes anteriores",
    couldNotLoadEarlierMessagesTry:
      "No se pudieron cargar mensajes anteriores. Inténtalo de nuevo.",
    aHelloGoesALongWay: "Un hola llega lejos.",
    youreConnectedStartTheConversation:
      "Estáis conectados. Empieza la conversación.",
    doubleTapAndHoldForMessage:
      "Toca dos veces y mantén para acciones del mensaje",
    messageActions: "Acciones del mensaje",
    photoAttachment: "Adjunto de foto",
    seen: "Visto",
    sent: "Enviado",
    seenBy: {
      one: "Visto por {count}",
      other: "Visto por {count}",
    },
    reply: "Responder",
    replyingTo: "Respondiendo a {name}",
    cancelReply: "Cancelar respuesta",
    repliedToPhoto: "Foto",
    reactWith: "Reaccionar con {emoji}",
    removeReaction: "Quitar tu reacción {emoji}",
    reactionsCount: {
      one: "{emoji} {count} reacción. Toca dos veces para cambiar tu reacción.",
      other:
        "{emoji} {count} reacciones. Toca dos veces para cambiar tu reacción.",
    },
    reactionFailed: "No pudimos guardar tu reacción. Inténtalo de nuevo.",
    searchConversation: "Buscar en esta conversación",
    closeSearch: "Cerrar búsqueda",
    noMessagesMatch: "Ningún mensaje coincide.",
    searchFailed: "No pudimos buscar en esta conversación.",
    searchHint: "Escribe una palabra para encontrarla en esta conversación.",
    yourMessage: "Tu mensaje",
    messageFrom: "Mensaje de {name}",
    messageRequests: "Solicitudes de mensaje",
    messageRequests2: "SOLICITUDES DE MENSAJE",
    wantsToMessageYou: "{name} quiere enviarte un mensaje",
    accept: "Aceptar",
    acceptMessageRequestFrom: "Aceptar solicitud de mensaje de {name}",
    declineMessageRequestFrom: "Rechazar solicitud de mensaje de {name}",
    you: "Tú",
    couldntAnswerThatRequestTryAgain:
      "No se pudo responder a esa solicitud. Inténtalo de nuevo.",
    yourPhotoLibraryCouldNotOpen: "No se pudo abrir tu biblioteca de fotos.",
    messagesCanBeUpToCharacters:
      "Los mensajes pueden tener hasta {MAX_MESSAGE_TEXT_LENGTH} caracteres. Edita tu borrador e inténtalo de nuevo.",
    thisMessageWasNotSentUpdate:
      "Este mensaje no se envió. Actualiza tu borrador o quita el adjunto, e inténtalo de nuevo.",
    weCouldntConfirmThisMessageRetry:
      "No pudimos confirmar este mensaje. Reintentar envía el mismo mensaje, no un duplicado.",
    weCouldntPrepareThisAttachmentTry:
      "No pudimos preparar este adjunto. Inténtalo de nuevo cuando quieras.",
  },
  circle: {
    searchMoments: "Buscar en los momentos de este círculo",
    searchFailed: "No pudimos buscar ahora.",
    noMomentsMatch: "Ningún momento coincide.",
    tryAnotherWord: "Prueba otra palabra.",
    weeklyDigestHeading: "Tu semana en Circles del {week}",
    weeklyDigestIntro:
      "Esto es lo que pasó en tus círculos esta semana ({week}):",
    weeklyDigestOpen: "Abre Circles para ponerte al día.",
    weeklyDigestMomentCount: {
      one: "{count} momento nuevo",
      other: "{count} momentos nuevos",
    },
    aPlaceToBelong: "UN LUGAR AL QUE PERTENECER",
    findYourPeople: "Encuentra a tu gente.",
    createACircle: "Crear un círculo",
    lifeIsBetterTogether: "LA VIDA ES MEJOR JUNTOS",
    yourKindOfPeople: "Tu tipo de gente.",
    bigPassionsYourKindOfPeople: "Grandes pasiones.\nTu tipo de gente.",
    exploreOutdoorCircles: "Explorar círculos de aire libre",
    exploreTheOutdoors: "Explorar el aire libre ↗",
    findACircleForYourThing: "Encuentra un círculo para lo tuyo…",
    searchCircles: "Buscar círculos",
    circleCategories: "Categorías de círculos",
    swipeSidewaysToBrowseAllCircle:
      "Desliza de lado para ver todas las categorías de círculos",
    discoverCircles: "Descubrir círculos",
    weCouldntLoadYourCircles: "No pudimos cargar tus círculos.",
    yourPeopleAreOutThere: "Tu gente está ahí fuera.",
    noCirclesFound: "No se encontraron círculos.",
    joinACommunityThatFeelsLike:
      "Únete a una comunidad que se sienta como tú, o crea una nueva.",
    tryADifferentSearchOrStart:
      "Prueba otra búsqueda o empieza un círculo para esta pasión.",
    weCouldntLoadMoreCirclesYour:
      "No pudimos cargar más círculos. Los círculos ya cargados siguen aquí.",
    weCouldntRefreshCirclesYourLoaded:
      "No pudimos actualizar los círculos. Los círculos ya cargados siguen aquí.",
    retryLoadingMoreCircles: "Reintentar cargar más círculos",
    refreshCircles: "Actualizar círculos",
    showMoreCircles: "Mostrar más círculos",
    youveReachedTheEndOfThese: "Llegaste al final de estos círculos.",
    yourCircle: "Tu círculo",
    tryAgainWhenYoureReady: "{message} Inténtalo de nuevo cuando quieras.",
    aLittleSpaceJustForMembers: "Un pequeño espacio, solo para miembros.",
    joinThisCircleToSeeIts:
      "Únete a este círculo para ver su bienvenida, normas y momento fijado.",
    weCouldntLoadThisCirclesHome:
      "No pudimos cargar el Inicio de este círculo.",
    homeIsGettingReady: "El Inicio se está preparando.",
    theCirclesWelcomeAndGuidelinesWill:
      "La bienvenida y las normas del círculo aparecerán aquí cuando estén disponibles.",
    pausedActivityNotice:
      "Este círculo está en pausa. Las publicaciones nuevas, comentarios y actividad en vivo no están disponibles. El contenido existente y la membresía siguen accesibles.",
    getToKnowThisCircle: "Conoce este círculo.",
    exploreSharedMomentsAndMeetThe:
      "Explora momentos compartidos y conoce a las personas que hacen este círculo.",
    exploreMoments: "Explorar momentos",
    aNoteFromYourCircle: "UNA NOTA DE TU CÍRCULO",
    noWelcomeMessageHasBeenSet:
      "Aún no se ha configurado un mensaje de bienvenida.",
    circleGuidelines: "NORMAS DEL CÍRCULO",
    thisCircleHasntConfiguredAnyCircle:
      "Este círculo aún no ha configurado normas.",
    pinnedMoment: "MOMENTO FIJADO",
    noMomentIsPinnedRightNow: "No hay ningún momento fijado ahora.",
    editCircleHome: "Editar Inicio del círculo",
    theseDetailsAppearToPeopleWho:
      "Estos detalles aparecen a quienes pueden ver el Inicio de este círculo.",
    welcomeMessage: "MENSAJE DE BIENVENIDA",
    welcomeMessage2: "Mensaje de bienvenida",
    writeAWelcomeForYourCircle: "Escribe una bienvenida para tu círculo…",
    rulesOnePerLine: "NORMAS — UNA POR LÍNEA",
    rules:
      "{ruleCount}/{CIRCLE_HOME_RULES_MAX} normas · {longestRuleLength}/{CIRCLE_HOME_RULE_MAX}",
    circleRulesOnePerLine: "Normas del círculo, una por línea",
    beKindAndMakeRoomFor:
      "Sé amable y haz espacio para los demás.\\nRespeta la privacidad.",
    savingHome: "Guardando Inicio…",
    saveHomeDetails: "Guardar detalles del Inicio",
    retrySavingHome: "Reintentar guardar Inicio",
    wereRefreshingHomePermissionsYourWelcome:
      "Estamos actualizando los permisos del Inicio. Tu borrador de bienvenida y normas sigue aquí; los detalles de la publicación fijada vuelven cuando se confirmen.",
    pinnedPost: "Publicación fijada",
    pinOneExistingMomentChoosingA:
      "Fija un momento existente. Elegir una publicación nunca cambia el borrador de bienvenida o normas.",
    currentlyPinned: "FIJADA ACTUALMENTE",
    unpinning: "Quitando fijado…",
    unpinThisPost: "Desfijar esta publicación",
    nothingIsPinnedYetChooseAn:
      "Aún no hay nada fijado. Elige un momento existente abajo.",
    chooseAReplacement: "ELIGE UN REEMPLAZO",
    chooseAPostToPin: "ELIGE UNA PUBLICACIÓN PARA FIJAR",
    updatingPinnedPost: "Actualizando publicación fijada…",
    noLoadedCirclePostsAreAvailable:
      "No hay publicaciones del círculo cargadas disponibles para fijar.",
    showMoreCirclePosts: "Mostrar más publicaciones del círculo",
    retryPinnedPostChange: "Reintentar cambio de publicación fijada",
    circlePromptHeading: "PREGUNTA DEL CÍRCULO",
    thePromptCouldNotBeLoaded: "No pudimos cargar la pregunta de este círculo.",
    openResponseFrom: "Abrir la respuesta de {name}",
    answerThePrompt: "Responder a la pregunta",
    setOnePromptNewPostsIn:
      "Define una pregunta. Las publicaciones nuevas de este círculo se reúnen bajo ella.",
    noPromptIsActiveRightNow: "No hay ninguna pregunta activa ahora.",
    aPhotoOrVideo: "Una foto o un video",
    circlePrompt: "Pregunta del círculo",
    askTheCircleSomething: "Pregunta algo al círculo",
    savePrompt: "Guardar pregunta",
    changePrompt: "Cambiar pregunta",
    setPrompt: "Definir pregunta",
    clearPrompt: "Quitar pregunta",
    weCouldntLoadMoreTheAlready:
      "No pudimos cargar más {itemName}. Los {itemName} que ya están aquí siguen disponibles.",
    weCouldntRefreshTheAlreadyHere:
      "No pudimos actualizar {itemName}. Los {itemName} que ya están aquí siguen disponibles.",
    retryLoadingMore: "Reintentar cargar más {itemName}",
    refresh: "Actualizar {itemName}",
    aSpaceForGoodCompany: "Un espacio para buena compañía.",
    circleGuidelinesAreSharedWithApproved:
      "Las normas del círculo se comparten con los miembros aprobados.",
    thisCircleHasntConfiguredAnyGuidelines:
      "Este círculo aún no ha configurado normas.",
    checkingThisCirclesGuidelines: "Comprobando las normas de este círculo…",
    weCouldntConfirmThisCirclesGuidelines:
      "No pudimos confirmar las normas de este círculo ahora.",
    circleGuidelinesArentAvailableRightNow:
      "Las normas del círculo no están disponibles ahora.",
    leaveThisCircle: "Salir de este círculo",
    youOwnThisCircleAppointModerators:
      "Eres el propietario de este círculo. Nombra moderadores en Gestionar para ayudar a cuidar tu comunidad.",
    requestToJoinThisCircleTo:
      "Solicita unirte a este círculo para ver sus momentos y unirte a la conversación.",
    weCouldntLoadThisCirclesMoments:
      "No pudimos cargar los momentos de este círculo.",
    makeTheFirstConnection: "Haz la primera conexión.",
    shareAMomentWithTheCircle:
      "Comparte un momento con el círculo y da a la gente de qué hablar.",
    showMoreMoments: "Mostrar más momentos",
    youveReachedTheEndOfThese2: "Llegaste al final de estos momentos.",
    privateCircle: "Círculo privado",
    shareInvite: "Únete a {name} en Circles",
    privacyPublic: "público",
    privacyPrivate: "privado",
    roleOwner: "propietario",
    roleModerator: "moderador",
    roleMember: "miembro",
    publicCircle: "Círculo público",
    youreOwner: " · Eres el propietario",
    youreModerator: " · Eres moderador",
    youreMember: " · Eres miembro",
    collapseCircleDescription: "Contraer descripción del círculo",
    readTheFullCircleDescription: "Leer la descripción completa del círculo",
    showLessAboutThisCircle: "Mostrar menos sobre este círculo",
    readAboutThisCircle: "Leer sobre este círculo",
    circleChat: "Chat del círculo",
    postHere: "Publicar",
    invite: "Invitar",
    membershipRequested: "Membresía solicitada",
    requestToJoin: "Solicitar unirse",
    joinThisCircle: "Unirse a este círculo",
    cancelMembershipRequest: "Cancelar solicitud de membresía",
    circleHome: "Inicio del círculo",
    setTheWelcomeCircleGuidelinesAnd:
      "Define la bienvenida, las normas del círculo y un momento existente fijado.",
    checkingHomeEditingPermission: "Comprobando permiso de edición del Inicio…",
    homeEditingIsUnavailableUntilPermissions:
      "La edición del Inicio no está disponible hasta que se puedan confirmar los permisos.",
    manageMembers: "Gestionar miembros",
    weCouldntLoadMembersToManage: "No pudimos cargar miembros para gestionar.",
    noMemberRequestsOrMembersYet: "Aún no hay solicitudes ni miembros.",
    joinRequestsAndMembersWillAppear:
      "Las solicitudes de unión y los miembros aparecerán aquí cuando haya personas que gestionar.",
    requestingToJoin: "Solicitando unirse",
    approvingRequest: "Aprobando solicitud…",
    approveRequest: "Aprobar solicitud",
    removingModeratorRole: "Quitando rol de moderador…",
    appointingModerator: "Nombrando moderador…",
    removeModeratorRole: "Quitar rol de moderador",
    appointModerator: "Nombrar moderador",
    decliningRequest: "Rechazando solicitud…",
    removingMember: "Eliminando miembro…",
    removeMember: "Eliminar miembro",
    showMoreMembers: "Mostrar más miembros",
    bannedPeople: "Sancionados",
    peopleYouRemoveAreBanned:
      "Las personas eliminadas del círculo no pueden pedir unirse de nuevo hasta que se levante su sanción.",
    weCouldntLoadBans:
      "No pudimos cargar a las personas sancionadas de este círculo.",
    noOneIsBanned: "Nadie está sancionado en este círculo.",
    bannedOn: "Sancionado el {date}",
    liftBan: "Levantar sanción",
    liftingBan: "Levantando sanción…",
    liftBanFor: "Levantar la sanción de {name}",
    banLifted: "Se levantó la sanción de {name}. Puede pedir unirse de nuevo.",
    weCouldntLiftBan:
      "No pudimos levantar la sanción de {name}. Inténtalo de nuevo.",
    showMoreBans: "Mostrar más personas sancionadas",
    moderatePosts: "Moderar publicaciones",
    weCouldntLoadPostsToModerate:
      "No pudimos cargar publicaciones para moderar.",
    noCirclePostsToModerate: "No hay publicaciones del círculo para moderar.",
    momentsSharedWithThisCircleWill:
      "Los momentos compartidos con este círculo aparecerán aquí.",
    showLess: "Mostrar menos",
    readFullMoment: "Leer momento completo",
    removingPost: "Eliminando publicación…",
    removeFromCircle: "Quitar del círculo",
    lookAfterYourPeople: "Cuida a tu gente.",
    ownersAppointModeratorsOwnersAndModerators:
      "Los propietarios nombran moderadores. Propietarios y moderadores mantienen el círculo acogedor.",
    reviewReportedMomentsAndRecordA:
      "Revisa los momentos reportados y registra una decisión final de Conservar o Eliminar.",
    openReports: "Abrir Reportes",
    membersOnly: "Solo miembros.",
    joinTheCircleToMeetIts: "Únete al círculo para conocer a su gente.",
    weCouldntLoadTheMembers: "No pudimos cargar a los miembros.",
    noMembersToShowYet: "Aún no hay miembros que mostrar.",
    approvedMembersWillAppearHereWhen:
      "Los miembros aprobados aparecerán aquí cuando se unan al círculo.",
    openSProfile: "Abrir el perfil de {name}",
    opensThisMembersProfile: "Abre el perfil de este miembro.",
    youveReachedTheEndOfThese3: "Llegaste al final de estos miembros.",
    thisCircleLinkIsntValid: "Este enlace de círculo no es válido.",
    findACircleThatFeelsLike:
      "Encuentra un círculo que se sienta como en casa.",
    weCouldntLoadThisCircle: "No pudimos cargar este círculo.",
    thisCircleCouldntBeOpened: "No se pudo abrir este círculo.",
    itMayNoLongerBeAvailable: "Puede que ya no esté disponible.",
    circleSections: "Secciones del círculo",
    backToYourPeople: "Volver a tu gente",
    circleSpace: "ESPACIO DEL CÍRCULO",
    yourRequestIsWithTheCircle:
      "Tu solicitud está con el propietario del círculo.",
    youreInSayHelloToYour: "Ya estás dentro. ¡Saluda a tu gente!",
    couldntRequestToJoinCheckYour:
      "No se pudo solicitar unirse a {name}. Comprueba tu conexión e inténtalo de nuevo.",
    couldntJoinCheckYourConnectionAnd:
      "No se pudo unir a {name}. Comprueba tu conexión e inténtalo de nuevo.",
    homeEditingIsUnavailableWhilePermissions:
      "La edición del Inicio no está disponible mientras se actualizan los permisos.",
    homeDetailsSaved: "Detalles del Inicio guardados.",
    pinnedPostChangesAreUnavailableWhile:
      "Los cambios de la publicación fijada no están disponibles mientras se actualizan los permisos.",
    replacePinnedPost: "Reemplazar publicación fijada",
    pinThisPost: "Fijar esta publicación",
    theCirclePromptCouldNotBe:
      "No se pudo guardar la pregunta del círculo. Inténtalo de nuevo.",
    isNowAMember: "{name} ahora es miembro.",
    isNowAModerator: "{name} ahora es moderador.",
    weCouldntUpdateSRoleTry:
      "No pudimos actualizar el rol de {name}. Inténtalo de nuevo.",
    sRequestWasDeclined: "Se rechazó la solicitud de {name}.",
    wasRemovedFromTheCircle: "Se eliminó a {name} del círculo.",
    weCouldntDeclineSRequestTry:
      "No pudimos rechazar la solicitud de {name}. Inténtalo de nuevo.",
    weCouldntRemoveTryAgain:
      "No pudimos eliminar a {name}. Inténtalo de nuevo.",
    isNowInYourCircle: "{name} ahora está en tu círculo.",
    weCouldntApproveSRequestTry:
      "No pudimos aprobar la solicitud de {name}. Inténtalo de nuevo.",
    thePostWasRemovedFromThe: "La publicación se quitó del círculo.",
    weCouldntRemoveThatPostTry:
      "No pudimos quitar esa publicación. Inténtalo de nuevo.",
    weCouldntUpdateYourMembership: "No pudimos actualizar tu membresía.",
    weCouldntOpenTheCircleChat:
      "No pudimos abrir el chat del círculo. Comprueba tu conexión e inténtalo de nuevo.",
    keepTheWelcomeMessageUnderCharacters:
      "Mantén el mensaje de bienvenida por debajo de {CIRCLE_HOME_WELCOME_MAX} caracteres.",
    useUpToRules: "Usa hasta {CIRCLE_HOME_RULES_MAX} normas.",
    keepEachRuleUnderCharacters:
      "Mantén cada norma por debajo de {CIRCLE_HOME_RULE_MAX} caracteres.",
    eachCircleRuleNeedsToBe: "Cada norma del círculo debe ser única.",
    thatChangeCouldNotBeSaved:
      "No se pudo guardar ese cambio. Inténtalo de nuevo.",
    yourRequestHasBeenSentTo: "Tu solicitud se ha enviado al propietario.",
    youreInMakeYourselfAtHome: "Ya estás dentro. Siéntete como en casa.",
    yourMembershipRequestWasCancelled: "Tu solicitud de membresía se canceló.",
    youveLeftThisCircle: "Has salido de este círculo.",
    chooseAJpegPngWebpPhoto:
      "Elige una foto JPEG, PNG o WebP, o un video MP4. Otros formatos aún no son compatibles.",
    weCouldntUseThatMediaSelection:
      "No pudimos usar esa selección de media. Elige un archivo compatible e inténtalo de nuevo.",
    chooseMediaNoLargerThanMib: "Elige media de no más de {maxUploadMb} MiB.",
    circleCoversNeedAJpegPng:
      "Las portadas de círculo necesitan una foto JPEG, PNG o WebP.",
    circleSettings: "Ajustes del círculo",
    onlyTheOwnerSeesThese:
      "Solo tú puedes cambiar esto. Moderadores y miembros no ven esta sección.",
    circleName: "Nombre",
    description: "Descripción",
    saveCircleDetails: "Guardar detalles",
    savingCircleDetails: "Guardando…",
    circleDetailsSaved: "Detalles del círculo guardados.",
    onlyTheOwnerCanChangeThese:
      "Solo el propietario del círculo puede cambiar estos ajustes.",
    changeCover: "Cambiar portada",
    choosingCover: "Eligiendo portada…",
    coverReady: "Nueva portada lista. Guarda los detalles para conservarla.",
    publicAnyoneCanFind:
      "Público: cualquiera puede encontrar este círculo y unirse al momento. Quienes ya pertenecen se quedan.",
    privateNewPeopleAsk:
      "Privado: quienes ya pertenecen se quedan. Las personas nuevas piden unirse y tú las apruebas.",
    handOverOwnership: "Entregar la propiedad",
    handOverNote:
      "Elige un miembro o moderador. Pasas a ser moderador y luego puedes salir.",
    confirmHandOver: "¿Entregar la propiedad a {name}? Pasas a ser moderador.",
    handOver: "Entregar",
    handingOver: "Entregando…",
    ownershipHandedTo:
      "{name} ahora es propietario de este círculo. Puedes salir desde Acerca de.",
    noOneElseToHandThisTo:
      "Aún no hay otros miembros o moderadores a quienes entregar este círculo.",
    deleteThisCircle: "Eliminar este círculo",
    deleteCircleNote:
      "Esto elimina el círculo para todos. Escribe el nombre del círculo para confirmar.",
    typeTheCircleName: "Escribe el nombre del círculo",
    deleteCircle: "Eliminar círculo",
    deletingCircle: "Eliminando…",
    circleDeleted: "Círculo eliminado.",
    removeAndBanQuestion: "¿Eliminar a {name} y sancionarlo?",
    removeAndBanNote:
      "Eliminar a un miembro es una sanción. No puede pedir unirse de nuevo hasta que levantes la sanción en Gestionar.",
    removeAndBan: "Eliminar y sancionar",
    leaveThisCircleQuestion: "¿Salir de este círculo?",
    leaveThisCircleNote:
      "Dejarás de ver las publicaciones de este círculo. Si es privado, tendrás que pedir unirte de nuevo y ser aprobado.",
    leaveCircleConfirm: "Salir del círculo",
    noEvents: "Nada próximo.",
    noEventsYet: "Cuando este círculo planifique algo, aparecerá aquí.",
    eventsFailed: "No pudimos cargar los eventos.",
    scheduleEvent: "Programar evento",
    schedulingEvent: "Programando…",
    eventTitle: "Título",
    eventTitleRequired: "Ponle al evento un título corto",
    eventWhen: "Cuándo",
    eventWhenHint: "Usa AAAA-MM-DD HH:mm, en tu hora local.",
    eventEnds: "Termina",
    eventWhere: "Dónde",
    eventDetails: "Detalles",
    going: "Voy",
    maybe: "Quizá",
    notGoing: "No voy",
    goingCount: {
      one: "{count} va",
      other: "{count} van",
    },
    maybeCount: {
      one: "{count} quizá",
      other: "{count} quizá",
    },
    deleteEvent: "Eliminar evento",
    deleteEventQuestion: "¿Eliminar este evento?",
    deleteEventNote: "Las personas que respondieron ya no lo verán.",
    eventFailed: "No pudimos guardar eso.",
    rsvpFailed: "No pudimos guardar tu respuesta.",
    chooseStart: "Elige una hora de inicio, como 2026-12-20 18:30.",
    chooseEnd: "Elige una hora de fin, como 2026-12-20 20:00.",
    hostedBy: "Organizado por {name}",
    replySelected: "{reply}, seleccionado",
    inviteNotFound: "Invitación no encontrada",
    inviteLinkInvalid: "Este enlace de invitación falta o ya no es válido.",
    signInToOpenInvite: "Inicia sesión para abrir esta invitación al círculo.",
    youreInvited: "Estás invitado",
    privateInviteBody:
      "{name} es un círculo privado. Al aceptar se envía una solicitud que pueden aprobar los anfitriones.",
    publicInviteBody: "Únete a {name} y conoce a la gente de dentro.",
    inviteExpires: "Caduca {when}",
    alreadyAMember: "Ya eres miembro de este círculo.",
    inviteRedeemFailed: "No pudimos aceptar esa invitación.",
    openCircle: "Abrir círculo",
    acceptInvite: "Aceptar invitación",
    creatingInvite: "Creando invitación…",
    inviteCreated: "Invitación lista para compartir",
    inviteCreateFailed: "No pudimos crear una invitación.",
    copyInviteLink: "Copiar enlace de invitación",
  },
  common: {
    show: "Mostrar",
    hide: "Ocultar",
    showPassword: "Mostrar contraseña",
    hidePassword: "Ocultar contraseña",
    messages: "Mensajes",
    profile: "Perfil",
    yourCircles: "Tus círculos",
    checkYourConnectionAndTryAgain:
      "Comprueba tu conexión e inténtalo de nuevo.",
    tryAgain: "Intentar de nuevo",
    exploreCircles: "Explorar círculos",
    moments: "Momentos",
    yourProfile: "Tu perfil",
    goLive: "Transmitir en vivo",
    following: "Siguiendo",
    refreshMoments: "Actualizar momentos",
    signIn: "Iniciar sesión",
    weCouldntConfirmYourSignIn: "No pudimos confirmar tu inicio de sesión.",
    cancel: "Cancelar",
    emailAddress: "CORREO ELECTRÓNICO",
    checkAvailability: "Comprobar disponibilidad",
    findCircles: "Buscar círculos",
    joinCircle: "Unirse al círculo",
    editInterests: "Editar intereses",
    shareAMoment: "Compartir un momento",
    open: "Abrir {name}",
    requested: "Solicitado",
    videoUnavailable: "Video no disponible",
    retryVideo: "Reintentar video",
    videoUnavailable2: "Video no disponible.",
    photoUnavailable: "Foto no disponible",
    retryPhoto: "Reintentar foto",
    photoUnavailable2: "Foto no disponible.",
    decline: "Rechazar",
    reports: "Reportes",
    circle: "Círculo",
    refreshPermissions: "Actualizar permisos",
    close: "Cerrar",
    delete: "Eliminar",
  },
  counts: {
    circle: {
      one: "{count} círculo",
      other: "{count} círculos",
    },
    circlePartial: {
      one: "{count}+ círculo",
      other: "{count}+ círculos",
    },
    circleNoun: {
      one: "círculo",
      other: "círculos",
    },
    follower: {
      one: "{count} seguidor",
      other: "{count} seguidores",
    },
    followerNoun: {
      one: "seguidor",
      other: "seguidores",
    },
    member: {
      one: "{count} miembro",
      other: "{count} miembros",
    },
    memberNoun: {
      one: "miembro",
      other: "miembros",
    },
    moment: {
      one: "{count} momento",
      other: "{count} momentos",
    },
    momentNoun: {
      one: "momento",
      other: "momentos",
    },
  },
  create: {
    momentSavedWillSendWhenBack:
      "Guardado. Tu momento se compartirá cuando vuelvas a estar en línea.",
    uploadingMedia: "Subiendo tus medios…",
    uploadingMediaPercent: "Subiendo tus medios… {percent}%",
    cancelUpload: "Cancelar subida",
    uploadCancelledDraftKept: "Subida cancelada. Se conserva tu borrador.",
    discardThisDraftQuestion: "¿Descartar este borrador?",
    discardThisDraftNote: "Lo que has escrito hasta ahora no se guardará.",
    discardDraft: "Descartar borrador",
    checkPublishingAvailability: "Comprobar disponibilidad de publicación",
    checkStoriesAvailability: "Comprobar disponibilidad de Historias",
    whatBringsYouTogether: "¿QUÉ OS UNE?",
    whoCanJoin: "¿QUIÉN PUEDE UNIRSE?",
    publicAnyoneCanJoin: "Público · cualquiera puede unirse",
    privateApprovalNeeded: "Privado · se necesita aprobación",
    shareWith: "COMPARTIR CON",
    allSignedInPeople: "Todas las personas con sesión iniciada",
    everyone: "Todos",
    audienceAllSignedInPeopleGuests:
      "Audiencia: todas las personas con sesión iniciada. Los invitados no pueden ver historias.",
    selectedCircle: "Círculo seleccionado: {name}.",
    onlyApprovedCircleMembersCanWatch:
      " Solo los miembros aprobados del círculo pueden verlas.",
    findingYourSelectedCircle: "Buscando tu círculo seleccionado…",
    couldntLoadTheSelectedCircleRetry:
      "No se pudo cargar el círculo seleccionado. Reintenta o elige explícitamente Todas las personas con sesión iniciada.",
    couldntLoadTheSelectedCircleRetry2:
      "No se pudo cargar el círculo seleccionado. Reintenta o elige Todos.",
    retrySelectedCircle: "Reintentar círculo seleccionado",
    selectedCircleIsUnavailableChooseAll:
      "El círculo seleccionado no está disponible. Elige Todas las personas con sesión iniciada u otro círculo aprobado; tu audiencia seleccionada no ha cambiado.",
    selectedCircleIsUnavailableChooseEveryone:
      "El círculo seleccionado no está disponible. Elige Todos u otro círculo.",
    closeComposer: "Cerrar compositor",
    recordVideo: "Grabar video",
    n30sOr60s720pWhereSupported:
      "30 s o 60 s · 720p donde se admita · hasta {value} MiB. La captura puede detenerse antes al alcanzar el límite de tamaño.",
    sMib: "{value} s · {width} × {height} · {value2} MiB",
    changeVideo: "Cambiar video",
    retakeVideo: "Volver a grabar video",
    removeVideo: "Quitar video",
    changeSelectedPhoto: "Cambiar foto seleccionada",
    add: "Añadir {value}",
    changePhoto: "Cambiar foto",
    add2: "Añadir",
    aCoverPhoto: "una foto de portada",
    aPhotoOrVideo: "una foto o un video",
    chooseAPhotoOrExistingMp4: "Elige una foto o un MP4 existente.",
    jpegPngWebpOrMp4Up: "JPEG, PNG, WebP o MP4 · hasta {maxUploadMb} MiB",
    removePhoto: "Quitar foto",
    creationModes: "Modos de creación",
    swipeSidewaysToChooseMomentStory:
      "Desliza horizontalmente para elegir Momento, Historia, Círculo o Transmitir en vivo",
    moment: "Momento",
    story: "Historia",
    aLittleMoreYou: "Un poco más de ti.",
    retryPublication: "Reintentar publicación",
    publishYourMoment: "Publicar tu momento",
    publishYourStory: "Publicar tu historia",
    createYourCircle: "Crear tu círculo",
    startLiveSession: "Iniciar sesión en vivo",
    publishingYourStory: "Publicando tu historia…",
    publishingYourMoment: "Publicando tu momento…",
    preparingAndUploadingEncryptedMedia:
      "Preparando y subiendo medios cifrados…",
    aKindWordGoesALong:
      "Una palabra amable llega lejos. Mantén tu círculo acogedor.",
    recordAVideo: "Grabar un video",
    createACircle: "Crear un círculo",
    startALiveConversation: "Iniciar una conversación en vivo",
    shareAStory: "Compartir una historia",
    makeALittleConnection: "HAZ UNA PEQUEÑA CONEXIÓN",
    bringYourPeopleTogether: "Reúne a tu gente.",
    aMomentInRealTime: "Un momento, en tiempo real.",
    aLittleOfYourDay: "Un poco de tu día.",
    whatsYourWorldToday: "¿Cómo es tu mundo hoy?",
    makeYourselfAtHome: "Siéntete como en casa.",
    signInToShareSomethingCreate:
      "Inicia sesión para compartir algo, crear tu propia comunidad o transmitir en vivo.",
    circleName: "NOMBRE DEL CÍRCULO",
    liveSessionTitle: "TÍTULO DE LA SESIÓN EN VIVO",
    eGSundayCoffeeClub: "p. ej. Café del domingo",
    whatAreWeTalkingAbout: "¿De qué vamos a hablar?",
    aboutYourCircle: "SOBRE TU CÍRCULO",
    description: "DESCRIPCIÓN",
    yourStory: "TU HISTORIA",
    yourMoment: "TU MOMENTO",
    whatBringsYourPeopleTogether: "¿Qué une a tu gente?",
    aThoughtAStorySomethingWorth:
      "Un pensamiento, una historia, algo que valga la pena compartir…",
    characters: "{value} / {STORY_TEXT_MAX_CODE_POINTS} caracteres",
    disappearsAfter24Hours: "Desaparece a las 24 horas",
    yourStoryStopsBeingVisibleAfter:
      "Tu historia deja de ser visible a las 24 horas. Esto no promete la eliminación del archivo subido.",
    checkingRetrySafePublishing:
      "Comprobando publicación segura ante reintentos…",
    retrySafePublishingIsNotEnabled:
      "La publicación segura ante reintentos aún no está activada. Puedes grabar y previsualizar en local; Publicar no estará disponible hasta que se instale la actualización de base de datos revisada.",
    circleCoversNeedAJpegPng:
      "Las portadas de círculo necesitan una foto JPEG, PNG o WebP. Se eliminó el video.",
    chooseASupportedCoverPhotoFor:
      "Elige una foto de portada compatible para tu círculo.",
    photoLibraryCouldNotOpenCheck:
      "No se pudo abrir la biblioteca de fotos. Comprueba los permisos del dispositivo.",
    liveBroadcastingNeedsACirclesDevelopment:
      "La transmisión en vivo necesita un build de desarrollo o de lanzamiento de Circles. Expo Go puede previsualizar las pantallas sociales.",
    yourStoryIsSharedItDisappears:
      "Tu historia está compartida. Desaparece a las 24 horas.",
    yourMomentIsOutInThe: "Tu momento ya está en el mundo.",
    aNewCircleANewBeginning: "Un nuevo círculo. Un nuevo comienzo.",
    storyPublicationHasntBeenConfirmedYour:
      "La publicación de la historia no se ha confirmado. Tu borrador está bloqueado; Reintentar comprueba la misma historia sin otra subida ni publicación.",
    publicationHasntBeenConfirmedYourDraft:
      "La publicación no se ha confirmado. Tu borrador está bloqueado para que Reintentar compruebe la misma publicación sin crear otra.",
    signInAgainBeforePublishingYour:
      "Vuelve a iniciar sesión antes de publicar. Tu borrador sigue aquí.",
    youNoLongerHavePermissionTo:
      "Ya no tienes permiso para compartir con esta audiencia. Elige otra audiencia e inténtalo de nuevo.",
    theOriginalPublicationCannotBeReused:
      "La publicación original no se puede reutilizar. Reintentar conserva su identificador original; cambiar el borrador inicia una publicación nueva.",
    retrySafePublishingIsTemporarilyUnavailable:
      "La publicación segura ante reintentos no está disponible temporalmente. Se ha conservado tu borrador local.",
    yourVideoIsTooLargeTo:
      "Tu video es demasiado grande para subirlo. Elige un clip más pequeño.",
    thisDraftCouldNotBePublished:
      "Este borrador no se pudo publicar. Revisa sus medios y el texto, e inténtalo de nuevo.",
    couldNotShareYourDraftIs:
      "No se pudo compartir. Tu borrador sigue aquí. Inténtalo de nuevo.",
  },
  dev: {
    themeLab: "Laboratorio de temas",
    previewPalettesOnlyWithinThemeLab:
      "Vista previa de paletas solo dentro del Laboratorio de temas. Elegir una paleta no cambia el tema de la app.",
    themeLabPreviewPalette: "Paleta de vista previa del Laboratorio de temas",
    changesThePreviewInThemeLab:
      "Cambia solo la vista previa del Laboratorio de temas; no cambia el tema de la app.",
    previewPalette: "Paleta de vista previa {displayName}",
    preview: "Vista previa {displayName}",
    scopedTokenSet: "Conjunto de tokens con alcance",
    previewActionTokens: "Tokens de acción de vista previa",
    theseControlsUseTheSelectedScoped:
      "Estos controles usan la paleta con alcance seleccionada; no aplican ajustes a toda la app.",
    recordsALocalThemeLabPreview:
      "Registra una interacción local de vista previa del Laboratorio de temas.",
    previewToken: "Vista previa del token {label}",
    scopedPreviewDetails: "Detalles de vista previa con alcance",
    previewInteractions: "Interacciones de vista previa: {pressCount}",
    lastAction: "Última acción: {lastAction}",
    scopedPaletteValues: "Valores de la paleta con alcance",
    liveValuesForTheSelectedTheme:
      "Valores en vivo de la vista previa del Laboratorio de temas seleccionada.",
    light: "Claro",
    dark: "Oscuro",
    selectedPreviewPalette: "Paleta de vista previa {displayName} seleccionada",
    previewedToken: "Token {label} previsualizado",
    noPreviewActionsYet: "Aún no hay acciones de vista previa",
    pseudoLocale: "Pseudo-idioma (en-XA)",
    pseudoLocaleHint:
      "Muestra cada cadena traducida acentuada y alargada para encontrar texto sin traducir y diseños recortados. Solo en builds de desarrollo.",
    pseudoLocaleOn: "Activado: el texto traducido se acentúa y alarga.",
    pseudoLocaleOff: "Desactivado: se muestra el catálogo en inglés.",
  },
  discover: {
    showMore: "Mostrar más {itemLabel}",
    thisLoadedPageIsFullRefine:
      "Esta página cargada de {itemLabel} está llena. Afina tu búsqueda o inténtalo de nuevo para una página nueva.",
    youveReachedTheEndOfThese: "Has llegado al final de estos {itemLabel}.",
    weCouldntLoadMoreYourLoaded:
      "No pudimos cargar más {itemLabel}. Los {itemLabel} ya cargados siguen aquí.",
    weCouldntRefreshYourLoadedAre:
      "No pudimos actualizar {itemLabel}. Los {itemLabel} ya cargados siguen aquí.",
    retryLoadingMore: "Reintentar cargar más {itemLabel}",
    refresh: "Actualizar {itemLabel}",
    followYourCuriosity: "SIGUE TU CURIOSIDAD",
    theresMoreOutThere: "Hay más por ahí.",
    peoplePassionsPlaces: "Personas, pasiones, lugares…",
    searchPeopleCirclesMomentsAndLive:
      "Busca personas, círculos, momentos y conversaciones en vivo",
    clearSearch: "Borrar búsqueda",
    discoverCategories: "Categorías de descubrimiento",
    swipeSidewaysToBrowseAllDiscover:
      "Desliza horizontalmente para explorar todas las categorías",
    peopleToKnow: "Personas para conocer",
    makeAConnection: "HAZ UNA CONEXIÓN",
    updatingAConnectionOtherFollowActions:
      "Actualizando una conexión. Otras acciones de Seguir no están disponibles temporalmente.",
    viewSProfile: "Ver el perfil de {name}",
    tryAgainWhenYoureReady:
      "{followErrorText} Inténtalo de nuevo cuando estés listo/a.",
    openYourProfile: "Abrir tu perfil",
    weCouldntLoadPeopleToKnow: "No pudimos cargar personas para conocer.",
    noPeopleFound: "No se encontraron personas.",
    tryAnotherNameOrHandle: "Prueba otro nombre o identificador.",
    aCircleForYourThing: "Un círculo para lo que te apasiona",
    weCouldntLoadCircles: "No pudimos cargar círculos.",
    noCirclesFound: "No se encontraron círculos.",
    aNewPassionDeservesANew: "Una nueva pasión merece un nuevo círculo.",
    weCouldntLoadMoments: "No pudimos cargar momentos.",
    noMomentsFound: "No se encontraron momentos.",
    tryAnotherWordOrExploreA: "Prueba otra palabra o explora un círculo.",
    openLiveMomentByWatching:
      "Abrir momento en vivo: {title} de {name}, {viewers} viendo",
    openThisLiveMoment: "Abrir este momento en vivo",
    watching: "{name} · {viewers} viendo",
    weCouldntLoadLiveMoments: "No pudimos cargar momentos en vivo.",
    aQuietMomentForNow: "Un momento tranquilo, por ahora.",
    noOneIsLiveRightNow:
      "Nadie está en vivo ahora. Empieza una conversación en tiempo real.",
    liveMoments: "momentos en vivo",
    itemPeople: "personas",
    itemCircles: "círculos",
    itemMoments: "momentos",
    yourConnectionsHaveBeenUpdated: "Tus conexiones se han actualizado.",
    weCouldntUpdateThisConnectionCheck:
      "No pudimos actualizar esta conexión. Comprueba tu conexión e inténtalo de nuevo.",
    unfollow: "Dejar de seguir",
    follow: "Seguir",
    updating: "Actualizando",
    pleaseWait: "Espera, por favor",
    updatingConnectionWith: "Actualizando conexión con {name}",
    unavailableWhileAnotherConnectionIsUpdating:
      "{followAction} {name} no disponible mientras se actualiza otra conexión",
    openLiveNowCheckingLiveSessions:
      "Abrir En vivo ahora, comprobando sesiones en vivo",
    liveNowChecking: "En vivo ahora · comprobando",
    openLiveNowLiveSessionsUnavailable:
      "Abrir En vivo ahora, sesiones en vivo no disponibles",
    liveNowUnavailable: "En vivo ahora · no disponible",
    openLiveNow: {
      one: "Abrir En vivo ahora, {count} sesión en vivo",
      other: "Abrir En vivo ahora, {count} sesiones en vivo",
    },
    liveNow: "En vivo ahora · {liveCount}",
    peopleYouMayKnow: "Personas que quizás conozcas",
    basedOnYourConnections: "SEGÚN TUS CONEXIONES",
    weCouldntLoadPeopleSuggestions:
      "No pudimos cargar sugerencias de personas.",
    noPeopleSuggestionsYet: "Aún no hay sugerencias.",
    followMorePeopleToSeeSuggestions:
      "Sigue a más personas para ver aquí sugerencias basadas en conexiones.",
    mutualConnections: {
      one: "{count} conexión en común",
      other: "{count} conexiones en común",
    },
  },
  errorReasons: {
    bannedFromCircle:
      "Te eliminaron de este círculo, así que no puedes volver a unirte hasta que un moderador levante la expulsión.",
    ownerCannotLeave:
      "El propietario no puede salir. Primero entrega el círculo a otra persona en Gestionar.",
    needsModerator:
      "Este círculo necesita otro moderador en tu espacio de edad antes de que puedas salir o publicar.",
    mutedByHost:
      "El anfitrión o un coanfitrión te ha silenciado en esta transmisión.",
    rateLimited: "Vas un poco rápido. Espera un momento e inténtalo de nuevo.",
    messageRequestLimit:
      "Has enviado muchas solicitudes de mensaje hoy. Inténtalo de nuevo mañana.",
    dateOfBirthRequired: "Confirma tu fecha de nacimiento para continuar.",
    unsupportedMedia:
      "Elige una foto JPEG, PNG o WebP, o un video MP4. Otros formatos aún no son compatibles.",
    mediaTooLarge:
      "Ese archivo es demasiado grande. Elige uno de menos de 20 MB.",
    postUnderReview: "Esto está en revisión, así que no se puede editar ahora.",
  },
  feed: {
    waitingToSend: {
      one: "{count} esperando para enviar",
      other: "{count} esperando para enviar",
    },
    commentSavedWillSendWhenBack:
      "Guardado. Tu comentario se enviará cuando vuelvas a estar en línea.",
    describeYourMedia: "Descríbelo para lectores de pantalla",
    describeYourMediaHint: "Por ejemplo: dos amigos riéndose en una ladera",
    editComment: "Editar",
    editYourComment: "Editar tu comentario",
    saveComment: "Guardar comentario",
    couldntSaveComment: "No se pudo guardar tu comentario. Inténtalo de nuevo.",
    commentEditedMarker: " · Editado",
    editCaption: "Editar pie de foto",
    edited: "Editado",
    editYourCaption: "Editar tu pie de foto",
    saveCaption: "Guardar pie de foto",
    captionUpdated: "Pie de foto actualizado.",
    couldntSaveCaption:
      "No pudimos guardar ese pie de foto. Inténtalo de nuevo.",
    thatLinkDoesntLookRight: "Ese enlace no parece correcto",
    theMomentLinkIsMissingA: "Al enlace del momento le falta un número válido.",
    backToHome: "Volver al inicio",
    signInToSeeThisMoment: "Inicia sesión para ver este momento",
    momentsAreSharedWithSignedIn:
      "Los momentos se comparten con personas que tienen la sesión iniciada.",
    thisMomentIsntAvailable: "Este momento no está disponible",
    itMayHaveBeenRemovedOr:
      "Puede haberse eliminado, o estar en un círculo al que no te has unido.",
    mediaLoading: "Cargando {label}",
    videoSharedBy: "Video compartido por {name}",
    photoSharedBy: "Foto compartida por {name}",
    photoOf: "Foto {current} de {total}",
    lessScrollingMoreBelonging: "MENOS DESPLAZAMIENTO. MÁS PERTENENCIA.",
    yourDailyConnection: "Tu conexión diaria",
    yourWorldALittleCloser: "Tu mundo, un poco más cerca",
    goodPeopleSharedPassionsRealMoments:
      "Buena gente. Pasiones compartidas. Momentos reales.",
    you: "Tú",
    feedFilters: "Filtros del muro",
    forYou: "Para ti",
    aSmallPauseInTheConnection: "Una pequeña pausa en la conexión.",
    reconnect: "Reconectar",
    followYourKindOfPeople: "Sigue a tu tipo de gente.",
    yourCircleStartsHere: "Tu círculo empieza aquí.",
    roomForYourFirstMoment: "Espacio para tu primer momento.",
    discoverCreatorsAndFollowThemTo:
      "Descubre creadores y síguelos para traer sus publicaciones aquí.",
    joinACircleToSeeWhat:
      "Únete a un círculo para ver lo que comparte tu comunidad.",
    beTheFirstToShareSomething:
      "Sé el primero en compartir algo que una a la gente.",
    findACircle: "Encontrar un círculo",
    explore: "Explorar",
    weCouldntLoadMoreMomentsYour:
      "No pudimos cargar más momentos. Los momentos ya cargados siguen aquí.",
    weCouldntRefreshMomentsYourLoaded:
      "No pudimos actualizar los momentos. Los momentos ya cargados siguen aquí.",
    retryLoadingMoreMoments: "Reintentar cargar más momentos",
    showMoreMoments: "Mostrar más momentos",
    youreAllCaughtUpGoMake: "Estás al día. Ve a crear un momento.",
    retry: "Reintentar {unavailableLabel}",
    commentsAndActionsAreUnavailableCheck:
      "Los comentarios y las acciones no están disponibles. Comprueba el acceso para intentarlo de nuevo.",
    checkCommentAccess: "Comprobar acceso a comentarios",
    unlikeMoment: "Quitar me gusta del momento",
    likeMoment: "Dar me gusta al momento",
    openComments: {
      one: "Abrir {count} comentario",
      other: "Abrir {count} comentarios",
    },
    likeCountValue: {
      one: "{count} me gusta",
      other: "{count} me gusta",
    },
    commentCountValue: {
      one: "{count} comentario",
      other: "{count} comentarios",
    },
    shareLead: "{name} en Circles: {excerpt}",
    shareMoment: "Compartir momento",
    removeSavedPost: "Quitar publicación guardada",
    saveMoment: "Guardar momento",
    openAllComments: "Abrir los {comments} comentarios",
    viewAllComments: {
      one: "Ver {count} comentario",
      other: "Ver los {count} comentarios",
    },
    openCircle: "Abrir el círculo {circleName}",
    comments: "Comentarios",
    theConversation: "La conversación",
    closeComments: "Cerrar comentarios",
    commentsAreUnavailable: "Los comentarios no están disponibles.",
    weCouldntLoadTheComments: "No pudimos cargar los comentarios.",
    yourAccessCouldNotBeConfirmed:
      "No se pudo confirmar tu acceso. Comprueba el acceso antes de volver a abrir.",
    beTheFirstToSaySomething: "Sé el primero en decir algo amable.",
    weCouldntLoadMoreCommentsTry:
      "No pudimos cargar más comentarios. Inténtalo de nuevo.",
    loadMoreComments: "Cargar más comentarios",
    addToTheConversation: "Añade a la conversación…",
    commentText: "Texto del comentario",
    sendingComment: "Enviando comentario",
    sendComment: "Enviar comentario",
    enterACommentToSend: "Escribe un comentario para enviar",
    openSProfile: "Abrir el perfil de {name}",
    momentOptions: "Opciones del momento",
    keepYourCircleKind: "Mantén tu círculo amable.",
    reportInappropriateContent: "Reportar contenido inapropiado",
    removeThisMomentQuestion: "¿Eliminar este momento?",
    removeThisMomentNote:
      "Se elimina para todos, junto con sus me gusta y comentarios. Esto no se puede deshacer.",
    removeMyMoment: "Eliminar mi momento",
    play: "Reproducir {accessibilityLabel}",
    retryAttachment: "Reintentar adjunto",
    sharingCouldNotOpen: "No se pudo abrir el compartir.",
    weCouldntAddYourCommentTry:
      "No pudimos añadir tu comentario. Inténtalo de nuevo.",
    reportReceivedThankYouForLooking:
      "Reporte recibido. Gracias por cuidar tu círculo.",
    weCouldntSendYourReportTry:
      "No pudimos enviar tu reporte. Inténtalo de nuevo.",
    postRemoved: "Publicación eliminada.",
    weCouldntRemoveThisPostTry:
      "No pudimos eliminar esta publicación. Inténtalo de nuevo.",
    weCouldntLikeThisPostTry:
      "No pudimos dar me gusta a esta publicación. Inténtalo de nuevo.",
    weCouldntRemoveYourReactionTry:
      "No pudimos quitar tu reacción. Inténtalo de nuevo.",
    savedToYourCollection: "Guardado en tu colección.",
    removedFromSavedPosts: "Quitado de las publicaciones guardadas.",
    weCouldntUpdateYourSavedPosts:
      "No pudimos actualizar tus publicaciones guardadas. Inténtalo de nuevo.",
    addAStoryOrAFew: "Añade una historia o unas pocas palabras primero.",
    removeUnsupportedCharactersFromYourStory:
      "Quita los caracteres no admitidos de tu historia.",
    keepYourStoryWithin2000: "Mantén tu historia dentro de 2000 caracteres.",
    addAMomentOrAFew: "Añade un momento o unas pocas palabras primero.",
    keepYourMomentUnder10000:
      "Mantén tu momento por debajo de 10 000 caracteres.",
    giveYourCircleANameWith:
      "Dale a tu círculo un nombre de al menos 2 caracteres.",
    keepYourCircleNameUnder140:
      "Mantén el nombre de tu círculo por debajo de 140 caracteres.",
    tellPeopleWhatBringsYourCircle:
      "Cuéntales a la gente qué une a tu círculo.",
    keepYourCircleDescriptionUnder5:
      "Mantén la descripción de tu círculo por debajo de 5000 caracteres.",
    chooseACategoryForYourCircle: "Elige una categoría para tu círculo.",
    keepYourCircleCategoryUnder80:
      "Mantén la categoría de tu círculo por debajo de 80 caracteres.",
    giveYourLiveSessionATitle: "Dale un título a tu sesión en vivo.",
  },
  live: {
    heartsCount: {
      one: "{count} corazón",
      other: "{count} corazones",
    },
    whoCanSeeThis: "Quién puede ver esto",
    justMe: "Solo yo",
    scheduledByYourCircles: "Programado en tus círculos",
    scheduledInCircleBy: "{host} en {circle}",
    removeThisChatMessageQuestion: "¿Eliminar este mensaje del chat?",
    removeThisChatMessageNote:
      "Desaparece para todos los que están viendo. Después aún puedes silenciar al espectador.",
    cancelThisScheduledStreamQuestion: "¿Cancelar esta transmisión programada?",
    cancelThisScheduledStreamNote: "“{title}” se quitará de Próximamente.",
    cancelStream: "Cancelar transmisión",
    weCouldntCancelThatStreamTry:
      "No pudimos cancelar esa transmisión. Comprueba tu conexión e inténtalo de nuevo.",
    endYourLiveMomentQuestion: "¿Terminar tu momento en vivo?",
    leavingEndsYourLiveMomentNote:
      "Salir de esta pantalla termina la transmisión para todos los que están viendo.",
    endLiveMoment: "Terminar momento en vivo",
    yourLiveMomentEndedInBackground:
      "Tu momento en vivo terminó cuando la app dejó la pantalla. Empieza uno nuevo cuando quieras.",
    backToLive: "Volver a En vivo",
    adminEndStream: "Finalizar transmisión (admin)",
    adminStreamEnded: "Transmisión finalizada",
    adminEndStreamLabel: "Finalizar la transmisión de {name} como admin",
    adminEndStreamConfirmTitle: "¿Finalizar esta transmisión?",
    adminEndStreamConfirmBody:
      "Esto finaliza la transmisión de {name} para todos y la registra como una retirada de administración.",
    adminEndStreamConfirm: "Finalizar transmisión",
    scheduleAStream: "Programar una transmisión",
    scheduleReminderNote: "Te avisaremos 15 minutos antes de que empiece.",
    streamTitle: "Título de la transmisión",
    whatAreYouStreaming: "¿Qué vas a transmitir?",
    startTime: "Hora de inicio",
    schedule: "Programar",
    comingUp: "Próximamente",
    weCouldntLoadScheduledStreams:
      "No pudimos cargar las transmisiones programadas.",
    scheduledStreamLabel: "{title}, {startsAt}",
    cancelScheduledStream: "Cancelar {title}",
    scheduleIn30Minutes: "En 30 minutos",
    scheduleIn1Hour: "En 1 hora",
    scheduleIn3Hours: "En 3 horas",
    scheduleTonightAt8pm: "Esta noche a las 20:00",
    scheduleTomorrowAt8pm: "Mañana a las 20:00",
    scheduleTomorrowSameTime: "Mañana, a la misma hora",
    startsTodayAt: "Hoy a las {time}",
    startsTomorrowAt: "Mañana a las {time}",
    startsOnDateAt: "{date} a las {time}",
    removeChatMessage: "Eliminar el mensaje de {name}",
    remove: "Eliminar",
    unmuteViewer: "Dejar de silenciar a {name}",
    muteViewerInStream: "Silenciar a {name} en esta transmisión",
    unmute: "Reactivar",
    mute: "Silenciar",
    thatLiveLinkDoesntLookRight: "Ese enlace en vivo no parece correcto.",
    theLinkIsMissingAValid:
      "Al enlace le falta una transmisión válida. Busca otra conexión.",
    findLiveStreams: "Buscar transmisiones en vivo",
    leaveLiveStream: "Salir de la transmisión en vivo",
    aMomentTogether: "UN MOMENTO JUNTOS",
    comeJoinTheMoment: "Ven y únete al momento.",
    signInToWatchLiveVideo:
      "Inicia sesión para ver video en vivo y unirte a la conversación.",
    weCouldntLoadThisLiveMoment: "No pudimos cargar este momento en vivo.",
    thisLiveMomentHasEnded: "Este momento en vivo ha terminado.",
    someMomentsAreBestEnjoyedAs:
      "Algunos momentos se disfrutan mejor mientras ocurren. Busca otra conexión.",
    watching: "{mediaBadgeLabel} · {viewers} viendo",
    thisRoomIsDirectItHolds:
      "Esta sala es directa. Admite al anfitrión y hasta cuatro espectadores.",
    liveVideoIsUnavailableCheckYour:
      "El video en vivo no está disponible. Comprueba tu conexión y vuelve a unirte.",
    rejoinLiveVideo: "Volver a unirte al video en vivo",
    with: "Con {name}",
    liveReactionsWillBeAvailableAfter:
      "Las reacciones en vivo estarán disponibles cuando se conecte el video",
    sendingLiveReaction: "Enviando reacción en vivo",
    sendLiveReaction: "Enviar reacción en vivo",
    sLiveStream: "Transmisión en vivo de {name}",
    inTheConversation: "En la conversación",
    liveChatWillBeAvailableAfter:
      "El chat en vivo estará disponible cuando se reconecte el video.",
    joiningLiveVideoBeforeChatIs:
      "Uniéndote al video en vivo antes de que el chat esté disponible.",
    reconnectingToLiveChat: "Reconectando al chat en vivo…",
    weCouldntLoadTheConversation: "No pudimos cargar la conversación.",
    sayHelloYourePartOfThis: "Saluda. Formas parte de este momento.",
    joinTheConversation: "Únete a la conversación…",
    waitingForLiveVideo: "Esperando el video en vivo…",
    liveChatMessage: "Mensaje del chat en vivo",
    liveChatWillBeAvailableAfter2:
      "El chat en vivo estará disponible cuando se conecte el video",
    sendingLiveChatMessage: "Enviando mensaje del chat en vivo",
    sendLiveChatMessage: "Enviar mensaje del chat en vivo",
    enterALiveChatMessageTo: "Escribe un mensaje del chat en vivo para enviar",
    leaveLiveConversation: "Salir de la conversación en vivo",
    wrapUpTheMoment: "¿Cerrar el momento?",
    leaveCameraSetup: "¿Salir de la configuración de la cámara?",
    wereSecuringYourLiveSessionLeave:
      "Estamos asegurando tu sesión en vivo. Salir de la configuración de la cámara estará disponible en cuanto tu sesión actual esté lista.",
    endingThisBroadcastDisconnectsYourViewers:
      "Terminar esta transmisión desconecta a tus espectadores y apaga tu cámara y micrófono.",
    leavingCameraSetupDisconnectsYourViewers:
      "Salir de la configuración de la cámara desconecta a tus espectadores y apaga tu cámara y micrófono.",
    waitingForYourSecureLiveSession:
      "Esperando tu permiso seguro de sesión en vivo antes de poder cancelar la configuración de la cámara.",
    keepConnecting: "Seguir conectando",
    inTheMomentTogether: "EN EL MOMENTO. JUNTOS.",
    live: "EN VIVO",
    beHereRightNow: "Está aquí, ahora mismo.",
    aFrontRowSeatToThe:
      "Un asiento en primera fila para las personas y pasiones que te gustan.",
    startALiveConversation: "Iniciar una conversación en vivo",
    cameraSetup: "CONFIGURACIÓN DE LA CÁMARA",
    liveWatching: "EN VIVO · {viewers} viendo",
    continueCameraSetup: "Continuar configuración de la cámara",
    liveConnectionsAreUnavailable:
      "Las conexiones en vivo no están disponibles.",
    aLittleQuietForNow: "Un poco de calma, por ahora.",
    noActiveBroadcastsYetGoLive:
      "Aún no hay transmisiones activas. Transmite en vivo, comparte una habilidad o pasa un rato con tu gente.",
    realPeopleRealTimeVideo: "Personas reales. Video en tiempo real.",
    toBroadcastAllowCameraAndMicrophone:
      "Para transmitir, permite el acceso a la cámara y al micrófono cuando se te pida. Únete desde la app Circles o un navegador compatible. Si el video no conecta, comprueba tu conexión e inténtalo de nuevo.",
    cameraOnConversationOpen: "Cámara encendida. Conversación abierta.",
    liveVideoUsesYourCameraAnd:
      "El video en vivo usa tu cámara y micrófono. En iOS y Android se necesita una build nativa de desarrollo o de producción; Expo Go no puede transmitir video WebRTC.",
    someNetworksNeedATurnRelay:
      "Algunas redes necesitan un relé TURN para un video fiable.",
    endLiveSession: "Terminar sesión en vivo",
    leaveCameraSetup2: "Salir de la configuración de la cámara",
    weCouldntSendYourMessageTry:
      "No pudimos enviar tu mensaje. Inténtalo de nuevo.",
    weCouldntSendThatReactionTry:
      "No pudimos enviar esa reacción. Inténtalo de nuevo.",
    yourLiveMomentIsComplete: "Tu momento en vivo ha terminado.",
    weCouldntEndThisLiveMoment:
      "No pudimos terminar este momento en vivo. Inténtalo de nuevo.",
    continueCameraSetup2: "Continuar configuración de la cámara: {title}",
    openLiveConversation: "Abrir conversación en vivo: {title}",
    yourStreamWillBeVisibleAfter:
      "Tu transmisión será visible cuando termine la configuración de la cámara.",
    hostedBy: "Organizado por {name}.",
    youWereDisconnectedFromThisLive:
      "Te desconectaron de este momento en vivo. Ábrelo de nuevo para intentarlo.",
    thisLiveMomentWasOpenedIn:
      "Este momento en vivo se abrió en otra ventana o dispositivo.",
    theLiveVideoConnectionCouldNot:
      "No se pudo restaurar la conexión de video en vivo. Vuelve a abrir este momento en vivo para intentarlo.",
    cameraSetupTimedOutStartA:
      "La configuración de la cámara agotó el tiempo. Empieza un momento en vivo nuevo para intentarlo.",
    weCouldntConnectToTheLive:
      "No pudimos conectar con la transmisión en vivo. Comprueba tu conexión e inténtalo de nuevo.",
    yourAccessToThisLiveMoment:
      "Se te ha revocado el acceso a este momento en vivo.",
    liveVideoNeedsADevelopmentOr:
      "El video en vivo necesita una build de desarrollo o de producción; Expo Go no puede cargar el módulo nativo de WebRTC.",
    liveVideoNativeSupportIsUnavailable:
      "El soporte nativo de video en vivo no está disponible. Reconstruye la app con el plugin de configuración de WebRTC.",
    liveVideoIsNotSupportedOn:
      "El video en vivo no es compatible con esta plataforma.",
    connectionPoorVideoQualityMayDrop:
      "Conexión: mala — la calidad del video puede bajar",
    connectionLostReconnecting: "Conexión perdida — reconectando",
    weCouldntCheckLiveCreationAvailability:
      "No pudimos comprobar la disponibilidad de creación en vivo. Inténtalo de nuevo.",
    checkingCreationAvailabilityPleaseTryAgain:
      "Comprobando disponibilidad de creación. Inténtalo de nuevo en breve.",
    liveVideoIsUnavailable: "El video en vivo no está disponible.",
    cohostsSeatCount: "{open} de {cap} copresentadores",
    cohostsTitle: "Copresentadores",
    inviteCohost: "Invitar",
    cohostInvited: "Invitación enviada",
    cohostOnStage: "En el escenario",
    cohostLeft: "Salió del escenario",
    acceptCohost: "Unirme como copresentador",
    declineCohost: "Rechazar",
    leaveCohostStage: "Salir del escenario",
    removeCohost: "Quitar copresentador",
    cancelCohostInvite: "Cancelar invitación",
    mutedPeople: "Personas silenciadas",
    nobodyIsMuted: "Nadie está silenciado.",
    cohostHistory: "Copresentadores anteriores",
    cohostsNeedLiveKit:
      "Los copresentadores están disponibles cuando En vivo usa LiveKit.",
    invitedBy: "Invitado por {name}",
  },
  liveStatus: {
    preparingCamera: "Preparando la cámara…",
    joiningLiveStream: "Uniéndose a la transmisión en vivo…",
    waitingForHostVideo: "Esperando el video del anfitrión…",
    rejoiningLiveStream: "Volviendo a unirse a la transmisión…",
    reconnectingLiveVideo: "Reconectando el video en vivo…",
    connectingLiveVideo: "Conectando el video en vivo…",
    disconnectedWhileInactive:
      "El video en vivo se desconectó mientras la app no estaba activa. Vuelve a unirte para continuar.",
  },
  moderation: {
    decisionKept: "Conservado",
    decisionRemoved: "Eliminado",
    thisReportsLinkIsntValid: "Este enlace de Reportes no es válido.",
    returnToACircleToReview: "Vuelve a un círculo para revisar sus reportes.",
    checkYourConnectionThenTryAgain:
      "Comprueba tu conexión e inténtalo de nuevo antes de revisar los reportes de este círculo.",
    reportsAreForCircleManagers:
      "Los reportes son para los gestores del círculo.",
    signInWithAnOwnerOr:
      "Inicia sesión con una cuenta de propietario o moderador para revisar los reportes de este círculo.",
    openReportCase: "Abrir caso de reporte {id}",
    opensTheCurrentReportDetailsAnd:
      "Abre los detalles del reporte actual y el historial de revisión.",
    lastReported: "Último reporte {lastReportedAt} · {statusLabel}",
    appeal: "Apelación",
    theAuthorAppealedThisRemoval: "El autor apeló esta eliminación.",
    thisAppealWasReviewedAndThe:
      "Esta apelación se revisó y la eliminación se mantiene.",
    thisAppealWasReviewedAndThe2:
      "Esta apelación se revisó y la eliminación se anuló en el registro. La publicación eliminada no se puede restaurar.",
    reviewerNote: "Nota del revisor: {decisionNote}",
    youCantDecideAnAppealAbout:
      "No puedes decidir una apelación sobre tu propia publicación. Otro propietario o moderador actual puede revisarla.",
    appealDecisionNote: "Nota de la decisión de apelación",
    optionalNoteForTheAppealRecord:
      "Nota opcional para el registro de la apelación",
    upholding: "Confirmando…",
    upholdRemoval: "Confirmar eliminación",
    overturning: "Anulando…",
    overturn: "Anular",
    overturnRemoval: "Anular eliminación",
    weCouldntRecordThatAppealDecision:
      "No pudimos registrar esa decisión de apelación. Inténtalo de nuevo.",
    noFinalDecisionHasBeenRecorded:
      "Aún no se ha registrado una decisión final.",
    by: "{decision} por",
    aFormerReviewer: "un revisor anterior",
    backToReportsQueue: "Volver a la cola de Reportes",
    reportsQueue: "Cola de reportes",
    yourModerationAccessChanged: "Tu acceso de moderación cambió.",
    refreshYourCurrentPermissionsBeforeViewing:
      "Actualiza tus permisos actuales antes de ver o revisar este reporte.",
    weCouldntLoadThisReport: "No pudimos cargar este reporte.",
    reportsAreAvailableOnlyToCurrent:
      "Los reportes solo están disponibles para los propietarios y moderadores actuales de este círculo.",
    circleCare: "CUIDADO DEL CÍRCULO",
    reviewReportedMomentsForThisCircle:
      "Revisa los momentos reportados de este círculo. Aquí nunca se muestran las identidades de quienes reportan.",
    refreshYourCurrentPermissionsBeforeViewing2:
      "Actualiza tus permisos actuales antes de ver o actuar sobre estos reportes.",
    weCouldntLoadReports: "No pudimos cargar Reportes.",
    noOpenReports: "No hay reportes abiertos.",
    noResolvedReports: "No hay reportes resueltos.",
    whenThisCircleHasAReport:
      "Cuando este círculo tenga un reporte que revisar, aparecerá aquí.",
    finalKeepAndRemoveDecisionsWill:
      "Las decisiones finales de Conservar y Eliminar aparecerán aquí.",
    showMoreReports: "Mostrar más reportes",
    youveReachedTheEndOfThese: "Llegaste al final de estos reportes.",
    decision: "Decisión",
    keptFinal: "Conservado — final",
    removedFinal: "Eliminado — final",
    removedHoldDaysLeft: {
      one: "En espera {count} día más, luego se elimina de forma permanente.",
      other:
        "En espera {count} días más, luego se elimina de forma permanente.",
    },
    removedHoldEndsWithAppeal:
      "La espera terminó. Se conserva hasta que se decida la apelación; luego se elimina si se confirma.",
    removedHoldEnded:
      "La espera terminó. Se eliminará de forma permanente en breve.",
    removedPermanentlyDeleted:
      "Eliminado de forma permanente tras su espera de 90 días.",
    finalCasesAreReadOnlyAnd:
      "Los casos finales son de solo lectura y los reportes posteriores no los reabren automáticamente.",
    youCantReviewYourOwnMoment: "No puedes revisar tu propio momento.",
    anotherCurrentOwnerOrModeratorCan:
      "Otro propietario o moderador actual puede revisar este reporte. Permanecerá abierto hasta entonces.",
    addAnOptionalPrivateReviewerNote:
      "Añade una nota privada opcional del revisor. Está limitada a {MODERATION_NOTE_MAX} caracteres.",
    resolutionNote: "Nota de resolución",
    optionalNoteForTheCirclesReviewer:
      "Nota opcional para el historial de revisores del círculo.",
    optionalNoteForTheReviewHistory:
      "Nota opcional para el historial de revisión",
    keeping: "Conservando…",
    keepMoment: "Conservar momento",
    removing: "Eliminando…",
    removeMoment: "Eliminar momento",
    confirmRemoval: "Confirmar eliminación",
    removeThisMoment: "¿Eliminar este momento?",
    thisRecordsAFinalRemoveDecision:
      "Esto registra una decisión final de Eliminar y quita el momento actual del círculo. No confirma el borrado del objeto en el proveedor.",
    confirmRemove: "Confirmar Eliminar",
    showReports: "Mostrar reportes de {label}",
    backToCircle: "Volver al círculo",
    reviewHistory: "Historial de revisión",
    caseHistory: "Historial del caso",
    appealFiled: "Apelación presentada {when}",
    appealDecided: "Apelación decidida {when}",
    whyPeopleReportedThis: "Por qué lo reportaron",
    noReportReasonsAreAvailable: "No hay motivos de reporte disponibles.",
    reportCase: "CASO DE REPORTE",
    reviewReports: "Revisar reportes",
    lastReported2: "{reportCount} {value} · último reporte {lastReportedAt}",
    currentMoment: "Momento actual",
    reportedMomentBy: "Momento reportado de {name}",
    thisMomentIsUnavailable: "Este momento no está disponible.",
    youCanStillRecordAFinal:
      "Aún puedes registrar una decisión final de Conservar o Eliminar para este caso.",
    open: "Abiertos",
    resolved: "Resueltos",
    recordingKeepDecision: "Registrando decisión de Conservar…",
    recordingRemoveDecision: "Registrando decisión de Eliminar…",
    keepDecisionRecorded: "Decisión de Conservar registrada.",
    removeDecisionRecorded: "Decisión de Eliminar registrada.",
    weCouldntRecordThatDecisionPlease:
      "No pudimos registrar esa decisión. Inténtalo de nuevo.",
    remove: "Eliminar",
    keepTheResolutionNoteUnderCharacters:
      "Mantén la nota de resolución por debajo de {MODERATION_NOTE_MAX} caracteres.",
  },
  onboarding: {
    optionalSetup: "CONFIGURACIÓN OPCIONAL",
    aFewPreferencesOnlyIfYou: "Algunas preferencias, solo si las quieres.",
    signInToChooseUpTo:
      "Inicia sesión para elegir hasta seis intereses y recibir sugerencias opcionales de círculos públicos. Tus intereses son privados en tu cuenta.",
    signInToPersonalise: "Inicia sesión para personalizar",
    skipOnboardingAndExploreCircles: "Saltar la bienvenida y explorar círculos",
    skipForNowAndExplore: "Saltar por ahora y explorar",
    weCouldntCheckYourSignIn: "No pudimos comprobar tu inicio de sesión.",
    reconnectThenTryAgainWeHavent:
      "Vuelve a conectarte e inténtalo de nuevo. No hemos cargado ningún detalle privado de configuración.",
    publicCircleSummary: {
      one: "{count} miembro · círculo público",
      other: "{count} miembros · círculo público",
    },
    privateCircleSummary: {
      one: "{count} miembro · círculo privado",
      other: "{count} miembros · círculo privado",
    },
    category: "Categoría: {category}",
    joined: "Unido/a",
    requestPending: "Solicitud pendiente",
    thisCircleIsNoLongerOpen:
      "Este círculo ya no está abierto para unirse de inmediato.",
    join: "Unirse a {name}",
    joiningIsYourChoiceNothingIs:
      "Unirte es tu elección. Nada se une automáticamente.",
    setupComplete: "CONFIGURACIÓN COMPLETA",
    yourCirclesSetupIsReady: "Tu configuración de Circles está lista.",
    youCanUpdateYourPrivateInterests:
      "Puedes actualizar tus intereses privados en cualquier momento desde tu perfil.",
    optionalSetup1Of3: "CONFIGURACIÓN OPCIONAL · 1 DE 3",
    whatAreYouInto: "¿Qué te gusta?",
    pickUpToSixInterestsFor:
      "Elige hasta seis intereses para sugerencias opcionales. Estas elecciones son privadas en tu cuenta y nunca aparecen en tu perfil.",
    ofSelected: "{length} de {MAX_INTERESTS} seleccionados",
    nextSeeCircles: "Siguiente: ver círculos",
    skipSetupAndExploreCircles: "Saltar la configuración y explorar círculos",
    skipAndExploreCircles: "Saltar y explorar círculos",
    optionalSetup2Of3: "CONFIGURACIÓN OPCIONAL · 2 DE 3",
    aFewPublicCirclesToExplore: "Algunos círculos públicos para explorar.",
    suggestionsAreBasedOnYourPrivate:
      "Las sugerencias se basan en tus elecciones privadas. Únete solo a las comunidades de las que realmente quieras formar parte.",
    weCouldntLoadSuggestions: "No pudimos cargar sugerencias.",
    yourInterestsAreSavedTryAgain:
      "Tus intereses están guardados. Inténtalo de nuevo o explora todos los círculos públicos.",
    weCouldntConfirmTheseSuggestions: "No pudimos confirmar estas sugerencias.",
    pleaseRefreshBeforeMakingAChoice:
      "Actualiza antes de elegir algo para esta cuenta.",
    refreshSuggestions: "Actualizar sugerencias",
    noCloseMatchesYet: "Aún no hay coincidencias cercanas.",
    thereArentAnySuggestionsToShow:
      "No hay sugerencias que mostrar ahora. Aun así puedes explorar todos los círculos públicos.",
    trySuggestionsAgain: "Probar sugerencias de nuevo",
    nextOptionalIntroduction: "Siguiente: presentación opcional",
    browseAllCircles: "Explorar todos los círculos",
    optionalSetup3Of3: "CONFIGURACIÓN OPCIONAL · 3 DE 3",
    aGentleFirstHelloIfYoud: "Un primer saludo suave, si quieres.",
    aShortIntroductionCanHelpPeople:
      "Una presentación breve puede ayudar a que la gente sepa por qué estás aquí. Sé amable, comparte solo lo que te resulte cómodo y deja espacio para una respuesta.",
    circlesEtiquetteNotACircleSpecific:
      "Etiqueta de Circles, no una norma de un círculo concreto. Nada se publicará hasta que revises y elijas publicar.",
    editableDraftPreview: "VISTA PREVIA DE BORRADOR EDITABLE",
    hiEveryoneImNewHereOne:
      "¡Hola a todos! Soy nuevo/a aquí. Algo que me encantaría compartir o aprender con este círculo es…",
    chooseAJoinedPublicCircle: "Elige un círculo público al que te hayas unido",
    introduceYourselfIn: "Preséntate en {name}",
    publicMembers: {
      one: "{count} miembro · público",
      other: "{count} miembros · público",
    },
    openMyEditableIntroduction: "Abrir mi presentación editable",
    chooseACircleAboveToContinue: "Elige un círculo arriba para continuar.",
    notNowExploreCircles: "Ahora no — explorar círculos",
    backToCircleSuggestions: "Volver a las sugerencias de círculos",
    backToSuggestions: "Volver a las sugerencias",
    weCouldntLoadYourSetup: "No pudimos cargar tu configuración.",
    yourPrivateInterestsWerentShownCheck:
      "No se mostraron tus intereses privados. Comprueba tu conexión e inténtalo de nuevo.",
    weCouldntConfirmThisSetup: "No pudimos confirmar esta configuración.",
    refreshToLoadPreferencesForThe:
      "Actualiza para cargar las preferencias de la cuenta con la que iniciaste sesión.",
    refresh: "Actualizar",
    makeCirclesALittleMoreYours: "Haz Circles un poco más tuyo",
    optionalPickPrivateInterestsAndExplore:
      "Opcional: elige intereses privados y explora sugerencias de círculos públicos. Tú decides si te unes a algo.",
    continueOptionalSetup: "Continuar configuración opcional",
    lessScrollingMoreBelonging: "MENOS DESPLAZAMIENTO. MÁS PERTENENCIA.",
    findYourPeopleOneSmallCircle:
      "Encuentra a tu gente, un círculo pequeño a la vez",
    aCircleIsASmallGroup:
      "Un círculo es un grupo pequeño en torno a algo que compartís. Cada semana un nuevo tema da a todos algo real de lo que hablar.",
    joinCircles: "Unirse a Circles",
    joinCirclesCreateYourAccount: "Únete a Circles, crea tu cuenta",
    whatACircleLooksLike: "CÓMO SE VE UN CÍRCULO",
    exampleCircleSundayBakers12Members:
      "Círculo de ejemplo: Panaderos del domingo, 12 miembros. Tema de esta semana: ¿Qué horneaste este fin de semana y con quién lo compartiste?",
    sundayBakers: "Panaderos del domingo",
    n12MembersWeeklyPrompt: "12 miembros · Tema semanal",
    thisWeeksPrompt: "TEMA DE ESTA SEMANA",
    whatDidYouBakeThisWeekend:
      "¿Qué horneaste este fin de semana y con quién lo compartiste?",
    n5RepliesThisWeek: "5 respuestas esta semana",
    yourInterestsCouldntBeSavedPlease:
      "No se pudieron guardar tus intereses. Inténtalo de nuevo.",
    weCouldntSaveThisStepPlease:
      "No pudimos guardar este paso. Inténtalo de nuevo.",
    youJoined: "Te uniste a {name}.",
    thatCircleNowNeedsApprovalSo:
      "Ese círculo ahora necesita aprobación, así que tu solicitud está pendiente.",
    weCouldntJoinThatCirclePlease:
      "No pudimos unirte a ese círculo. Inténtalo de nuevo.",
    weCouldntConfirmSetupForThis:
      "No pudimos confirmar la configuración de esta cuenta. Inténtalo de nuevo.",
    weCouldntFinishSetupPleaseTry:
      "No pudimos terminar la configuración. Inténtalo de nuevo.",
    circlesIsOnlyOpenToSigned:
      "Circles solo está abierto a miembros con sesión iniciada, así que nadie puede explorar personas, publicaciones o video en vivo sin una cuenta.",
  },
  profile: {
    searchYourMoments: "Buscar en tus momentos",
    searchSaved: "Buscar en tus momentos guardados",
    removeFollower: "Quitar",
    removeFollowerLabel: "Quitar a {name} de tus seguidores",
    removeFollowerTitle: "¿Quitar a este seguidor?",
    removeFollowerNote:
      "Deja de seguirte. No se le avisa, y puede volver a seguirte.",
    couldntRemoveFollower:
      "No se pudo quitar a ese seguidor. Inténtalo de nuevo.",
    signInToSeePeopleNote: "Inicia sesión para abrir esta lista.",
    peopleShowUpHere: "Las personas aparecerán aquí.",
    showMorePeople: "Mostrar más personas",
    followersTitle: "Seguidores",
    followingTitle: "Siguiendo",
    signInToSeePeople: "Inicia sesión para ver quién sigue a quién.",
    weCouldntLoadThisList: "No pudimos cargar esta lista.",
    noFollowersYet: "Aún no hay seguidores.",
    notFollowingAnyoneYet: "Aún no sigues a nadie.",
    opensThePeopleList: "Abre la lista de personas",
    profilePhoto: "Foto de perfil",
    coverPhoto: "Foto de portada",
    changeLabel: "Cambiar {label}",
    chooseAPhotoNotAVideo: "Elige una foto, no un video.",
    couldntUploadThatPhoto: "No pudimos subir esa foto. Inténtalo de nuevo.",
    useDeviceLanguage: "Usar el idioma del dispositivo",
    moreActionsFor: "Más acciones para {label}",
    report: "Reportar {label}",
    unfollowing: "Dejando de seguir…",
    following: "Siguiendo…",
    follow: "Seguir",
    openingConversation: "Abriendo conversación…",
    sayHello: "Saludar",
    openADirectConversationWith: "Abrir una conversación directa con {name}",
    editProfile: "Editar perfil",
    accountSettings: "CONFIGURACIÓN DE LA CUENTA",
    accountSecurity: "Cuenta y seguridad",
    operatorApprovedBadge: "Insignia aprobada por el operador",
    operatorApprovedBadgeDescription:
      "No es verificación de identidad (KYC), edad, correo ni autenticación.",
    operatorApprovedBadgeMeaning:
      "Insignia aprobada por el operador. No es verificación de identidad (KYC), correo, edad ni autenticación; no otorga privilegios.",
    connectEmailSignIn: "Conectar correo electrónico",
    notificationPreferences: "Preferencias de notificaciones",
    switchLanguage: "Idioma: {language}",
    back: "Atrás",
    goBackFromThisProfile: "Volver desde este perfil",
    thisPersonCouldntBeFound: "No se pudo encontrar a esta persona.",
    tryExploringOtherCreators: "Prueba a explorar otros creadores.",
    discoverPeople: "Descubrir personas",
    aSpaceThatsAllYou: "Un espacio que es todo tú.",
    signInToCreateYourProfile:
      "Inicia sesión para crear tu perfil, conectar con personas y guardar tus momentos favoritos.",
    makeYourselfAtHome: "Siéntete como en casa",
    weCouldntLoadThisProfile: "No pudimos cargar este perfil.",
    yourLittleCorner: "TU RINCÓN",
    meetYourPeople: "CONOCE A TU GENTE",
    signOut: "Cerrar sesión",
    aNewFaceANewConnection: "Una cara nueva. Una conexión nueva.",
    saved: "Guardados",
    weCouldntLoadYourSavedMoments: "No pudimos cargar tus momentos guardados.",
    weCouldntLoadTheseMoments: "No pudimos cargar estos momentos.",
    keepALittleInspiration: "Guarda un poco de inspiración.",
    yourFirstMomentAwaits: "Tu primer momento te espera.",
    moreMomentsToCome: "Más momentos por venir.",
    tapTheBookmarkOnAMoment:
      "Toca el marcador de un momento para guardarlo aquí.",
    aPhotoAThoughtASmall:
      "Una foto, un pensamiento, una pequeña parte de tu día.",
    weCouldntLoadMoreMomentsYour:
      "No pudimos cargar más momentos. Los momentos ya cargados siguen aquí.",
    weCouldntRefreshTheseMomentsYour:
      "No pudimos actualizar estos momentos. Los momentos ya cargados siguen aquí.",
    tryLoadingMore: "Probar a cargar más",
    loadMoreMoments: "Cargar más momentos",
    momentsLoadedEndOfList: {
      one: "{count} momento cargado. Fin de la lista.",
      other: "{count} momentos cargados. Fin de la lista.",
    },
    savedMomentsLoadedEndOfList: {
      one: "{count} momento guardado cargado. Fin de la lista.",
      other: "{count} momentos guardados cargados. Fin de la lista.",
    },
    momentsAllLoaded: {
      one: "Los {count} momento cargados.",
      other: "Los {count} momentos cargados.",
    },
    savedMomentsAllLoaded: {
      one: "Los {count} momento guardado cargados.",
      other: "Los {count} momentos guardados cargados.",
    },
    makeItYou: "Hazlo a tu manera.",
    closeProfileEditor: "Cerrar editor de perfil",
    yourName: "TU NOMBRE",
    requiredUpTo120Characters: "Obligatorio. Hasta 120 caracteres.",
    yourHandle: "TU IDENTIFICADOR",
    lettersNumbersUnderscores: "letras, números, guiones bajos",
    twoTo48CharactersUseLetters:
      "De 2 a 48 caracteres. Usa letras, números, guiones bajos, puntos o guiones.",
    aLittleAboutYou: "UN POCO SOBRE TI",
    upTo2000Characters: "Hasta 2000 caracteres.",
    saveProfile: "Guardar perfil",
    unmute: "Dejar de silenciar",
    mute: "Silenciar",
    reported: "Reportado",
    report2: "Reportar",
    youReported: "Reportaste a {label}",
    block: "Bloquear",
    block2: "Bloquear a {label}",
    conversation: "Conversación",
    messageRequestSentYouCanChat:
      "Solicitud de mensaje enviada. Podrás chatear cuando la acepte.",
    weCouldntOpenAConversationCheck:
      "No pudimos abrir una conversación. Comprueba tu conexión e inténtalo de nuevo.",
    couldntFollow:
      "No se pudo seguir a {name}. Comprueba tu conexión e inténtalo de nuevo.",
    couldntUnfollow:
      "No se pudo dejar de seguir a {name}. Comprueba tu conexión e inténtalo de nuevo.",
    unfollow: "Dejar de seguir",
    yourProfileFeelsALittleMore: "Tu perfil se siente un poco más tuyo.",
    youreSignedOutSeeYouSoon: "Cerraste sesión. Hasta pronto.",
    enterYourName: "Introduce tu nombre.",
    yourNameMustBeCharactersOr:
      "Tu nombre debe tener {A26_PROFILE_NAME_MAX_LENGTH} caracteres o menos.",
    yourHandleMustBeAtLeast:
      "Tu identificador debe tener al menos {A26_PROFILE_HANDLE_MIN_LENGTH} caracteres.",
    yourHandleMustBeCharactersOr:
      "Tu identificador debe tener {A26_PROFILE_HANDLE_MAX_LENGTH} caracteres o menos.",
    useLettersNumbersUnderscoresPeriodsOr:
      "Usa letras, números, guiones bajos, puntos o guiones en tu identificador.",
    yourBioMustBeCharactersOr:
      "Tu biografía debe tener {A26_PROFILE_BIO_MAX_LENGTH} caracteres o menos.",
    theseProfileDetailsNeedAnotherLook:
      "Estos detalles del perfil necesitan otra revisión. Revisa los campos e inténtalo de nuevo.",
    weCouldntUpdateYourProfileCheck:
      "No pudimos actualizar tu perfil. Comprueba tu conexión e inténtalo de nuevo.",
    momentsLoading: "momentos cargando",
    savedMomentsLoading: "momentos guardados cargando",
    momentsAreLoading: "los momentos se están cargando",
    savedMomentsAreLoading: "los momentos guardados se están cargando",
    momentsUnavailable: "momentos no disponibles",
    savedMomentsUnavailable: "momentos guardados no disponibles",
    momentsAreUnavailable: "los momentos no están disponibles",
    savedMomentsAreUnavailable: "los momentos guardados no están disponibles",
    momentsNoun: {
      one: "momento",
      other: "momentos",
    },
    momentsLoadedNoun: {
      one: "momento cargado",
      other: "momentos cargados",
    },
    savedMomentsNoun: {
      one: "momento guardado",
      other: "momentos guardados",
    },
    savedMomentsLoadedNoun: {
      one: "momento guardado cargado",
      other: "momentos guardados cargados",
    },
    momentsCount: {
      one: "{count} momento",
      other: "{count} momentos",
    },
    momentsLoadedCount: {
      one: "{count} momento cargado",
      other: "{count} momentos cargados",
    },
    savedMomentsCount: {
      one: "{count} momento guardado",
      other: "{count} momentos guardados",
    },
    savedMomentsLoadedCount: {
      one: "{count} momento guardado cargado",
      other: "{count} momentos guardados cargados",
    },
    followingStat: "siguiendo",
    followingCount: "{count} siguiendo",
  },
  recording: {
    localVideoPreview: "Vista previa de video local",
    thisVideoCouldNotPlayRetake:
      "Este video no se pudo reproducir. Vuélvelo a grabar o elige otro video MP4.",
    preparingLocalPlayback: "Preparando reproducción local…",
    pauseVideo: "Pausar video",
    playVideo: "Reproducir video",
    replayVideo: "Volver a reproducir",
    retake: "Volver a grabar",
    useVideo: "Usar video",
    useThePlaybackControlsToSeek:
      "Usa los controles de reproducción para buscar. Tu grabación permanece en este dispositivo hasta que publiques.",
    secondMaximumRecordingLength:
      "Duración máxima de grabación de {duration} segundos",
    s: "{duration} s",
    recordAVideo: "Grabar un video",
    aLocalDraftOnlyNothingIs: "Solo un borrador local: aún no se publica nada.",
    closeVideoRecorder: "Cerrar grabadora de video",
    cameraAccessIsNeeded: "Se necesita acceso a la cámara",
    readyWhenYouAre: "Listo cuando tú lo estés",
    shareASmallMoment: "Comparte un pequeño momento",
    recordA720pVideoWithSound:
      "Graba un video 720p con sonido. La grabación permanece en este dispositivo hasta que elijas Usar video y luego Publicar.",
    maximumVideoDuration: "Duración máxima del video",
    openDeviceSettings: "Abrir ajustes del dispositivo",
    tryPermissionsAgain: "Probar permisos de nuevo",
    checkPermissionsAgain: "Comprobar permisos de nuevo",
    startCamera: "Iniciar cámara",
    upToS: "Hasta {maxDurationSeconds} s",
    switchCamera: "Cambiar cámara",
    startingCamera: "Iniciando cámara…",
    finishingYourVideo: "Finalizando tu video…",
    startRecording: "Empezar a grabar",
    s2: "{elapsedSeconds} / {maxDurationSeconds} s",
    stopRecording: "Detener grabación",
    finishesTheLocalVideoAndOpens:
      "Finaliza el video local y abre una vista previa.",
    stop: "Detener",
    preparingYourPreview: "Preparando tu vista previa…",
    checkingTheLocalMp4BeforeThe:
      "Comprobando el MP4 local antes de abrir la vista previa.",
    addingYourVideoToThePost: "Añadiendo tu video a la publicación…",
    uploadAnExistingVideo: "Subir un video existente",
    inAppRecordingIsAvailableOn:
      "La grabación en la app está disponible en iOS y Android. En la web, usa Añadir una foto o video en el compositor para elegir un MP4 existente.",
    backToPost: "Volver a la publicación",
    recordingWasDiscardedWhenCirclesWent:
      "La grabación se descartó cuando Circles pasó a segundo plano. Puedes empezar de nuevo.",
    yourDeviceDoesNotHaveEnough:
      "Tu dispositivo no tiene suficiente espacio libre para grabar este video.",
    cameraOrMicrophoneAccessChangedCheck:
      "El acceso a la cámara o al micrófono cambió. Revisa los ajustes del dispositivo e inténtalo de nuevo.",
    weCouldntFinishThatRecordingPlease:
      "No pudimos terminar esa grabación. Inténtalo de nuevo.",
    weCouldntPrepareThatVideoRecord:
      "No pudimos preparar ese video. Grábalo de nuevo e inténtalo otra vez.",
    videoRecordingIsUnavailableBecauseThis:
      "La grabación de video no está disponible porque esta publicación no tiene un límite de carga usable.",
    weCouldntRequestCameraAndMicrophone:
      "No pudimos solicitar acceso a la cámara y al micrófono. Inténtalo de nuevo.",
    weCouldntOpenDeviceSettingsYou:
      "No pudimos abrir los ajustes del dispositivo. Puedes cambiar el acceso a la cámara y al micrófono allí y luego intentarlo de nuevo.",
    videoRecordingWasDiscarded: "Se descartó la grabación de video.",
    weCouldntStartTheCameraPlease:
      "No pudimos iniciar la cámara. Inténtalo de nuevo.",
    recordingIsAvailableInTheNative:
      "La grabación está disponible en la app nativa. En la web, sube un video MP4 existente.",
    cameraAndMicrophoneAccessAreNeeded:
      "Se necesita acceso a la cámara y al micrófono para grabar un video con sonido.",
  },
  safeErrors: {
    signInAgainBeforeSharingYourStory:
      "Vuelve a iniciar sesión antes de compartir tu historia.",
    chooseAnApprovedCircleOrAllSigned:
      "Elige un círculo aprobado o Todas las personas con sesión iniciada.",
    removeUnsupportedCharactersFromYourStory:
      "Elimina los caracteres no compatibles de tu historia.",
    keepYourStoryWithin2000Characters:
      "Mantén tu historia dentro de 2000 caracteres.",
    textStoriesCannotIncludeMedia:
      "Las historias de texto no pueden incluir medios.",
    addAStoryOrAFewWords: "Añade una historia o unas pocas palabras primero.",
    chooseATextPhotoOrVideoStory: "Elige una historia de texto, foto o video.",
    chooseAPhotoOrVideoBeforePublishing:
      "Elige una foto o un video antes de publicar.",
    useAManagedUploadForYourStory:
      "Usa una carga gestionada para tu historia. Vuelve a elegir el medio.",
    retryThePendingStoryBeforeChangingYour:
      "Reintenta la historia pendiente antes de cambiar tu borrador.",
    secureStoryPublicationIdentityIsUnavailableYour:
      "La identidad segura de publicación de la historia no está disponible. Se ha conservado tu borrador.",
    prepareTheStoryBeforePublishing: "Prepara la historia antes de publicar.",
    unableToReachTheAPICheckYour:
      "No se pudo contactar la API. Comprueba tu conexión e inténtalo de nuevo.",
    liveRelayCredentialsAreUnavailablePleaseRetry:
      "Las credenciales de retransmisión en vivo no están disponibles. Inténtalo de nuevo.",
    chooseAJPEGPNGWebPPhotoOr:
      "Elige una foto JPEG, PNG o WebP, o un video MP4. Otros formatos aún no son compatibles.",
    keepYourPhotoOrVideoUnder20: "Mantén tu foto o video por debajo de 20 MB.",
    thisMediaFileCouldNotBeRead: "No se pudo leer este archivo multimedia.",
    retryThePendingPublicationBeforeChangingYour:
      "Reintenta la publicación pendiente antes de cambiar tu borrador.",
    cameraAndMicrophoneAreNotReady: "La cámara y el micrófono no están listos.",
    weCouldntConfirmSetupForThisAccount:
      "No pudimos confirmar la configuración de esta cuenta.",
    chooseAJoinedPublicCircleFirst:
      "Elige primero un círculo público al que te hayas unido.",
    thatCircleIsNoLongerAvailableFor:
      "Ese círculo ya no está disponible para esta presentación. Elige un círculo público al que te hayas unido o explora en su lugar.",
    circleCoversNeedAJPEGPNGOr:
      "Las portadas de círculo necesitan una foto JPEG, PNG o WebP.",
    signInToShareYourStory: "Inicia sesión para compartir tu historia.",
    theSelectedCircleIsUnavailableYourDraft:
      "El círculo seleccionado no está disponible. Se han conservado tu borrador y tu audiencia.",
    storyPublicationCouldNotBeConfirmedFor:
      "No se pudo confirmar la publicación de la historia para esta cuenta.",
    theCameraDidNotReturnAVideo: "La cámara no devolvió un archivo de video.",
    thisMP4FileIsIncompleteOrDamaged:
      "Este archivo MP4 está incompleto o dañado. Grábalo de nuevo e inténtalo otra vez.",
    chooseAStandardMP4VideoQuickTimeWebM:
      "Elige un video MP4 estándar. QuickTime, WebM y otros formatos de video no son compatibles.",
    thisVideoMustUseH264Video:
      "Este video debe usar video H.264 con audio AAC.",
    thisVideoIsMissingTheMetadataNeeded:
      "A este video le faltan los metadatos necesarios para publicarlo.",
    theVideoUploadLimitIsUnavailableTry:
      "El límite de carga de video no está disponible. Inténtalo en breve.",
    keepYourRecordedVideoUnderTheAllowed:
      "Mantén tu video grabado por debajo del tamaño permitido.",
    thisRecordingIsLongerThanTheSelected:
      "Esta grabación es más larga que el límite de tiempo seleccionado.",
    thisFragmentedMP4RecordingIsNotSupported:
      "Esta grabación MP4 fragmentada no es compatible.",
    thisRecordingIsNoLongerAvailableRecord:
      "Esta grabación ya no está disponible. Grábala de nuevo e inténtalo otra vez.",
    thisVideoFileCouldNotBeRead:
      "No se pudo leer este archivo de video. Grábalo de nuevo e inténtalo otra vez.",
    thisVideoFileChangedBeforeItCould:
      "Este archivo de video cambió antes de poder inspeccionarlo.",
    thisVideoFileCouldNotBeRead2:
      "No se pudo leer este archivo de video por completo.",
    thisRecordingChangedAfterPreviewRecordIt:
      "Esta grabación cambió después de la vista previa. Grábala de nuevo e inténtalo otra vez.",
    retrySafePublishingIsTemporarilyUnavailableYour:
      "La publicación segura ante reintentos no está disponible temporalmente. Se ha conservado tu borrador local.",
  },
  safety: {
    copyText: "Copiar texto",
    copied: "Copiado.",
    couldntCopy: "No se pudo copiar. Inténtalo de nuevo.",
    weCouldntLoadBlockedAndMuted:
      "No pudimos cargar a las personas que bloqueaste o silenciaste.",
    chooseAReasonToReport: "Elige un motivo para reportar a {targetLabel}",
    whyAreYouReportingThis: "¿Por qué reportas esto?",
    reported: "Reportado",
    report: "Reportar",
    report2: "Reportar a {targetLabel}",
    deleteMy: "Eliminar mi {noun}",
    reportThis: "Reportar este {noun}",
    nounComment: "comentario",
    nounMessage: "mensaje",
    thisComment: "este comentario",
    thisMessage: "este mensaje",
    reasonHarassment: "Acoso o intimidación",
    reasonSexual: "Contenido sexual o inapropiado",
    reasonChildSafety: "Preocupación por seguridad infantil",
    reasonHateViolence: "Odio o violencia",
    reasonSpam: "Spam o estafa",
    reasonOther: "Otra cosa",
    blockedAndMuted: "BLOQUEADOS Y SILENCIADOS",
    blocked: "{name} · bloqueado/a",
    unblock: "Desbloquear",
    unblock2: "Desbloquear a {name}",
    muted: "{name} · silenciado/a",
    unmute: "Dejar de silenciar",
    unmute2: "Dejar de silenciar a {name}",
    reportReceivedThankYouForHelping:
      "Reporte recibido. Gracias por ayudar a mantener Circles seguro.",
    weCouldntSendYourReportTry:
      "No pudimos enviar tu reporte. Inténtalo de nuevo.",
    deleteThis: "¿Eliminar este {noun}?",
    itWillDisappearForEveryone: "Desaparecerá para todos.",
    couldntDeleteThatTryAgain:
      "No se pudo eliminar ese {noun}. Inténtalo de nuevo.",
    delete: "Eliminar {noun}",
    report3: "Reportar {noun}",
    youReportedThis: "Reportaste este {noun}",
    thisPerson: "esta persona",
    block: "¿Bloquear a {label}?",
    youWillNotSeeEachOther:
      "No se verán en ninguna parte de Circles y no podrán enviarse mensajes. Puedes desbloquearlos más tarde desde tu perfil.",
    block2: "Bloquear",
    blocked2: "Se bloqueó a {label}.",
    couldntBlockCheckYourConnectionAnd:
      "No se pudo bloquear a {label}. Comprueba tu conexión e inténtalo de nuevo.",
    unmuted: "Se dejó de silenciar a {label}.",
    mutedTheyWontBeTold: "Se silenció a {label}. No se les avisará.",
    couldntUpdateMuteForTryAgain:
      "No se pudo actualizar el silencio de {label}. Inténtalo de nuevo.",
    couldntUnblockTryAgain: "No se pudo desbloquear. Inténtalo de nuevo.",
    couldntUnmuteTryAgain: "No se pudo dejar de silenciar. Inténtalo de nuevo.",
  },
  shell: {
    openCirclesToCheckForUpdates:
      "Abre Circles para comprobar actualizaciones.",
    main: "Principal",
    shareAMomentOrCreateA: "Comparte un momento o crea un círculo",
    home: "Inicio",
    discover: "Descubrir",
    skipToContent: "Saltar al contenido",
    youAreOffline: "Estás sin conexión",
    youreOfflineShowingWhatsAlreadyLoaded:
      "Estás sin conexión. Mostrando lo que ya se cargó.",
    goBack: "Volver",
    circlesHome: "Inicio de Circles",
    searchCircles: "Buscar en Circles",
    findYourPeopleCirclesAndInspiration:
      "Encuentra a tu gente, círculos e inspiración",
    openMessages: "Abrir mensajes",
    openYourProfile: "Abrir tu perfil",
    yourSpace: "TU ESPACIO",
    open: "Abrir {label}",
    openLiveNow: "Abrir En vivo ahora",
    liveNow: "En vivo ahora",
    lessScrollingMoreBelonging: "Menos desplazamiento. Más pertenencia.",
    n2026Circles: "© 2026 Circles",
    findYourCircles: "Encuentra tus círculos",
    open2: "Abrir",
    join: "Unirse",
    smallCommunitiesBigConnections: "Comunidades pequeñas. Grandes conexiones.",
    loadingCircleRecommendations: "Cargando recomendaciones de círculos…",
    weCouldntLoadCircleRecommendationsCheck:
      "No pudimos cargar recomendaciones de círculos. Comprueba tu conexión e inténtalo de nuevo.",
    noCircleRecommendationsRightNow:
      "No hay recomendaciones de círculos ahora.",
    exploreAllCircles: "Explorar todos los círculos ↗",
    goodThingsStartWithACircle: "Las buenas cosas empiezan\ncon un círculo.",
    aSpaceForYourPeopleYour:
      "Un espacio para tu gente, tus pasiones y todo lo demás.",
    makeItYours: "Hazlo tuyo",
    theCirclesWay: "EL ESTILO CIRCLES",
    beYourselfBeKindMakeRoom:
      "Sé tú mismo. Sé amable.\nHaz espacio para alguien nuevo.",
    communityPreviewExampleCreatorProfilesAnd:
      "Vista previa de la comunidad · Perfiles de creadores de ejemplo y publicaciones iniciales seleccionadas.",
    circles: "círculos",
    bringingYourWorldTogether: "Reuniendo tu mundo…",
    somethingWentWrong: "Algo salió mal",
    thisScreenDidntLoadProperlyYour:
      "Esta pantalla no cargó correctamente. Tus publicaciones, mensajes y círculos están seguros. Inténtalo de nuevo y, si sigue fallando, cierra la app y ábrela de nuevo.",
    tryLoadingThisScreenAgain: "Intentar cargar esta pantalla de nuevo",
    circlesIsUndergoingMaintenance: "Circles está en mantenimiento.",
    liveNow2: "{value}, En vivo ahora",
    circles2: "Circles",
    updates: "Novedades",
    you: "Tú",
    yourRequestIsWithTheCircle:
      "Tu solicitud está con el propietario del círculo.",
    youreALittleCloserCircleJoined:
      "Estás un poco más cerca. ¡Te uniste al círculo!",
    couldntRequestToJoinCheckYour:
      "No se pudo solicitar unirse a {name}. Comprueba tu conexión e inténtalo de nuevo.",
    couldntJoinCheckYourConnectionAnd:
      "No se pudo unir a {name}. Comprueba tu conexión e inténtalo de nuevo.",
    membershipRequestedFor: "Membresía solicitada para {name}",
    requestToJoin: "Solicitar unirse a {name}",
    join2: "Unirse a {name}",
    signInBeforeSigningOutOf:
      "Inicia sesión antes de cerrar sesión en todos los dispositivos.",
    youreSignedOutOfAllDevices:
      "Cerraste sesión en todos los dispositivos. Vuelve a iniciar sesión para continuar.",
    thisDeviceCouldNotClearIncomplete:
      "Este dispositivo no pudo limpiar un inicio de sesión incompleto. Cierra y vuelve a abrir Circles antes de reintentar.",
    thisDeviceWasClearedButSecure:
      "Este dispositivo se limpió, pero no se pudo confirmar el cierre de sesión seguro. Inténtalo de nuevo en breve.",
    weCouldntConfirmSignInPlease:
      "No pudimos confirmar el inicio de sesión. Inténtalo de nuevo.",
    privateImageCleanupFailedRetrySecure:
      "Falló la limpieza de imágenes privadas. Reintenta el cierre de sesión seguro antes de continuar.",
    noUnreadMessages: "No hay mensajes sin leer",
    unreadMessages: {
      one: "{count} mensaje sin leer",
      other: "{count} mensajes sin leer",
    },
    openConversationWith: "Abrir conversación con {displayName}",
    checkingCreationAvailabilityPleaseTryAgain:
      "Comprobando disponibilidad de creación. Inténtalo de nuevo en breve.",
    liveIsUnavailableUntilSignedIos:
      "En vivo no estará disponible hasta que pasen las builds firmadas de iOS y Android, las comprobaciones reales del flujo de cuenta, el ensayo de copia de seguridad y restauración, y las pruebas de TURN en redes y dispositivos.",
    creationSettingsAreTemporarilyUnavailablePlease:
      "Los ajustes de creación no están disponibles temporalmente. Inténtalo de nuevo.",
    creatingNewCirclesIsTemporarilyPaused:
      "La creación de círculos nuevos está pausada temporalmente.",
    startingNewLiveConversationsIsTemporarily:
      "Iniciar nuevas conversaciones en vivo está pausado temporalmente.",
    connectEmailSignIn: "Conectar correo electrónico",
    emailConfirmation: "Confirmación de correo",
    liveConversations: "Conversaciones en vivo",
    secureSignIn: "Inicio de sesión seguro",
    yourInterests: "Tus intereses",
    updatePreferences: "Actualizar preferencias",
    themeLab: "Laboratorio de temas",
    conversation: "Conversación",
    liveConversation: "Conversación en vivo",
    circleReports: "Reportes del círculo",
    updateDetails: "Detalles de la novedad",
    pageNotFound: "Página no encontrada",
  },
  stories: {
    railAuthorLabel: "{owner}, {state}",
    authorsStories: "Historias de {name}",
    unwatchedStories: "historias sin ver",
    allWatched: "todas vistas",
    stories: "Historias",
    swipeSidewaysToBrowseStoriesThat:
      "Desliza horizontalmente para explorar historias que desaparecen a las 24 horas",
    signInToAddAStory: "Inicia sesión para añadir una historia",
    addStory: "Añadir historia",
    signInToShareAndWatch: "Inicia sesión para compartir y ver historias.",
    weCouldntLoadStoriesPleaseTry:
      "No pudimos cargar las Historias. Inténtalo de nuevo.",
    retryStories: "Reintentar Historias",
    loadingStories: "Cargando Historias…",
    storiesArentAvailableRightNow: "Las Historias no están disponibles ahora.",
    checkStoriesAvailability: "Comprobar disponibilidad de Historias",
    yourStory: "Tu historia",
    noStoriesRightNowShareA:
      "No hay historias ahora. Comparte un poco de tu día.",
    moreStories: "Más Historias",
    storyOf: "Historia {value} de {length}",
    of: "{value} de {length}",
    deleteYourStory: "Eliminar tu historia",
    closeStories: "Cerrar historias",
    storyPhoto: "Foto de historia: {text}",
    storyPhotoBy: "Foto de historia de {name}",
    thisStoryPhotoCouldNotLoad: "No se pudo cargar esta foto de historia.",
    storyVideoBy: "Video de historia de {name}",
    thisStorysMediaIsUnavailable:
      "El medio de esta historia no está disponible.",
    loadingStoryMedia: "Cargando medio de la historia",
    retryLoadingStoryMedia: "Reintentar carga del medio de la historia",
    thisStorysMediaCouldNotLoad: "No se pudo cargar el medio de esta historia.",
    retryStoryMedia: "Reintentar medio de la historia",
    couldntSaveThatYouViewedThis: "No se pudo guardar que viste esta historia.",
    retryMarkingStoryViewed: "Reintentar marcar historia como vista",
    retryMarkViewed: "Reintentar marcar como vista",
    savingView: "Guardando vista…",
    theStoryWasntDeletedTryDelete:
      "La historia no se eliminó. Intenta Eliminar de nuevo.",
    deletingStory: "Eliminando historia…",
    couldntRefreshOtherAuthors: "No se pudieron actualizar otros autores.",
    retryOtherAuthors: "Reintentar otros autores",
    previousStory: "Historia anterior",
    previous: "Anterior",
    resumeStory: "Reanudar historia",
    pauseStory: "Pausar historia",
    resume: "Reanudar",
    pause: "Pausar",
    nextStory: "Historia siguiente",
    next: "Siguiente",
    previousAuthor: "Autor anterior",
    nextAuthor: "Autor siguiente",
    preparingAuthorizedVideo: "Preparando video autorizado",
    loadingStories2: "Cargando historias",
    retryStories2: "Reintentar historias",
    signInToViewStories: "Inicia sesión para ver historias",
    storiesPaused: "Historias en pausa.",
    checkingYourSession: "Comprobando tu sesión…",
    thisStoryLinkIsNotAvailable: "Este enlace de historia no está disponible.",
    signInToViewStories2: "Inicia sesión para ver historias.",
    weCouldntConfirmAccessToThese:
      "No pudimos confirmar el acceso a estas historias. Actualiza para intentarlo de nuevo.",
    storiesAreNotAvailableYet: "Las Historias aún no están disponibles.",
    openingTheNextStories: "Abriendo las siguientes historias…",
    loadingStories3: "Cargando historias…",
    theseStoriesHaveExpiredOrAre:
      "Estas historias han caducado o ya no están disponibles.",
    deleteThisStoryItWillNo:
      "¿Eliminar esta historia? Ya no será visible para nadie.",
    deleteStory: "¿Eliminar historia?",
    itWillNoLongerBeVisible: "Ya no será visible para nadie.",
    checkingStoriesAvailability: "Comprobando disponibilidad de Historias…",
  },
  tabs: {
    forYou: "Para ti",
    people: "Personas",
    circles: "Círculos",
    posts: "Publicaciones",
    live: "En vivo",
    all: "Todo",
    direct: "Directos",
    home: "Inicio",
    feed: "Muro",
    members: "Miembros",
    events: "Eventos",
    about: "Acerca de",
    manage: "Gestionar",
    manageRequests: "Solicitudes ({count})",
    manageRequestsPartial: "Solicitudes ({count}+)",
    moments: "Momentos",
    saved: "Guardados",
  },
  time: {
    now: "ahora",
    minutesAgo: {
      one: "{value} min",
      other: "{value} min",
    },
    hoursAgo: {
      one: "{value} h",
      other: "{value} h",
    },
    daysAgo: {
      one: "{value} d",
      other: "{value} d",
    },
  },
} satisfies TranslatedCatalog;
