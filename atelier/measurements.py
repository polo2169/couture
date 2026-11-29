"""Ranges for optional body measurements, in cm except shoulder slope in degrees."""

OPTIONAL = {
    "upperBust": (38, 210, "tour de haut de poitrine"), "underBust": (34, 205, "tour de dessous de poitrine"),
    "biceps": (12, 68, "tour de bras"), "hpsToBust": (10, 55, "base du cou à la poitrine"),
    "hpsToWaistBack": (20, 75, "base du cou à la taille dos"), "waistToArmpit": (6, 45, "taille à l’aisselle"),
    "shoulderToElbow": (12, 55, "épaule au coude"), "shoulderSlope": (1, 35, "pente d’épaule"),
    "highHip": (35, 210, "petites hanches"), "waistToHighHip": (5, 28, "taille aux petites hanches"),
    "knee": (17, 90, "tour de genou"), "ankle": (12, 65, "tour de cheville"),
    "crotchToKnee": (8, 76, "entrejambe au genou"),
    "wrist": (8, 38, "tour de poignet"),
    "chest": (42, 210, "tour de poitrine"), "neck": (22, 65, "tour de cou"),
    "shoulder": (20, 75, "carrure"), "armLength": (18, 95, "longueur du bras"),
    "inseam": (15, 120, "entrejambe"), "rise": (12, 48, "montant"), "thigh": (20, 125, "tour de cuisse"),
}
