/** Exact calibrated ground & crown anchors + PNG dimensions for all 48 DTL Seated Actions V4 composites. */
export interface SeatedV4CrownAnchor {
  x: number;
  bandY: number;
  width: number;
}

export interface SeatedV4FrameAnchor {
  groundX: number;
  groundY: number;
  width: number;
  height: number;
  crown: SeatedV4CrownAnchor;
}

export const SEATING_V4_ANCHORS: Readonly<Record<string, SeatedV4FrameAnchor>> = {
  "idle_male_south": {
    "groundX": 0.5,
    "groundY": 0.9655172413793104,
    "width": 148,
    "height": 290,
    "crown": {
      "x": 0.5,
      "bandY": 0.13,
      "width": 0.7102
    }
  },
  "idle_male_southeast": {
    "groundX": 0.39644970414201186,
    "groundY": 0.9756944444444444,
    "width": 169,
    "height": 288,
    "crown": {
      "x": 0.42,
      "bandY": 0.125,
      "width": 0.6042
    }
  },
  "idle_male_east": {
    "groundX": 0.40437158469945356,
    "groundY": 0.9689655172413794,
    "width": 183,
    "height": 290,
    "crown": {
      "x": 0.38,
      "bandY": 0.13,
      "width": 0.5830000000000001
    }
  },
  "idle_male_northeast": {
    "groundX": 0.3815028901734104,
    "groundY": 0.9828767123287672,
    "width": 173,
    "height": 292,
    "crown": {
      "x": 0.39,
      "bandY": 0.125,
      "width": 0.5936000000000001
    }
  },
  "idle_male_north": {
    "groundX": 0.49640287769784175,
    "groundY": 0.9862542955326461,
    "width": 139,
    "height": 291,
    "crown": {
      "x": 0.5,
      "bandY": 0.13,
      "width": 0.7632
    }
  },
  "idle_male_northwest": {
    "groundX": 0.622093023255814,
    "groundY": 0.9792387543252595,
    "width": 172,
    "height": 289,
    "crown": {
      "x": 0.58,
      "bandY": 0.125,
      "width": 0.6042
    }
  },
  "idle_male_west": {
    "groundX": 0.6171428571428571,
    "groundY": 0.986159169550173,
    "width": 175,
    "height": 289,
    "crown": {
      "x": 0.62,
      "bandY": 0.125,
      "width": 0.5830000000000001
    }
  },
  "idle_male_southwest": {
    "groundX": 0.5886075949367089,
    "groundY": 0.9726027397260274,
    "width": 158,
    "height": 292,
    "crown": {
      "x": 0.59,
      "bandY": 0.125,
      "width": 0.636
    }
  },
  "idle_female_south": {
    "groundX": 0.5126582278481012,
    "groundY": 0.95578231292517,
    "width": 158,
    "height": 294,
    "crown": {
      "x": 0.51,
      "bandY": 0.11499999999999999,
      "width": 0.6890000000000001
    }
  },
  "idle_female_southeast": {
    "groundX": 0.3888888888888889,
    "groundY": 0.9691780821917808,
    "width": 180,
    "height": 292,
    "crown": {
      "x": 0.41,
      "bandY": 0.11000000000000001,
      "width": 0.5936000000000001
    }
  },
  "idle_female_east": {
    "groundX": 0.3850267379679144,
    "groundY": 0.9689655172413794,
    "width": 187,
    "height": 290,
    "crown": {
      "x": 0.38,
      "bandY": 0.11000000000000001,
      "width": 0.5830000000000001
    }
  },
  "idle_female_northeast": {
    "groundX": 0.39226519337016574,
    "groundY": 0.9759450171821306,
    "width": 181,
    "height": 291,
    "crown": {
      "x": 0.39,
      "bandY": 0.11000000000000001,
      "width": 0.5936000000000001
    }
  },
  "idle_female_north": {
    "groundX": 0.4936708860759494,
    "groundY": 0.986159169550173,
    "width": 158,
    "height": 289,
    "crown": {
      "x": 0.5,
      "bandY": 0.11499999999999999,
      "width": 0.7313999999999999
    }
  },
  "idle_female_northwest": {
    "groundX": 0.6136363636363636,
    "groundY": 0.9793103448275862,
    "width": 176,
    "height": 290,
    "crown": {
      "x": 0.59,
      "bandY": 0.11000000000000001,
      "width": 0.5936000000000001
    }
  },
  "idle_female_west": {
    "groundX": 0.6179775280898876,
    "groundY": 0.9793103448275862,
    "width": 178,
    "height": 290,
    "crown": {
      "x": 0.62,
      "bandY": 0.11000000000000001,
      "width": 0.5830000000000001
    }
  },
  "idle_female_southwest": {
    "groundX": 0.5664739884393064,
    "groundY": 0.9724137931034482,
    "width": 173,
    "height": 290,
    "crown": {
      "x": 0.59,
      "bandY": 0.11000000000000001,
      "width": 0.6042
    }
  },
  "point_male_south": {
    "groundX": 0.5128205128205128,
    "groundY": 0.976271186440678,
    "width": 156,
    "height": 295,
    "crown": {
      "x": 0.47435897435897434,
      "bandY": 0.13,
      "width": 0.6342307692307693
    }
  },
  "point_male_southeast": {
    "groundX": 0.4426229508196721,
    "groundY": 0.976027397260274,
    "width": 183,
    "height": 292,
    "crown": {
      "x": 0.40437158469945356,
      "bandY": 0.13,
      "width": 0.5350819672131147
    }
  },
  "point_male_east": {
    "groundX": 0.41968911917098445,
    "groundY": 0.976027397260274,
    "width": 193,
    "height": 292,
    "crown": {
      "x": 0.35233160621761656,
      "bandY": 0.13,
      "width": 0.5073575129533678
    }
  },
  "point_male_northeast": {
    "groundX": 0.3978494623655914,
    "groundY": 0.9864864864864865,
    "width": 186,
    "height": 296,
    "crown": {
      "x": 0.3817204301075269,
      "bandY": 0.13,
      "width": 0.5337634408602151
    }
  },
  "point_male_north": {
    "groundX": 0.5102040816326531,
    "groundY": 0.9863481228668942,
    "width": 147,
    "height": 293,
    "crown": {
      "x": 0.48299319727891155,
      "bandY": 0.13,
      "width": 0.6684353741496599
    }
  },
  "point_male_northwest": {
    "groundX": 0.6449704142011834,
    "groundY": 0.9863481228668942,
    "width": 169,
    "height": 293,
    "crown": {
      "x": 0.5739644970414202,
      "bandY": 0.13,
      "width": 0.5814201183431953
    }
  },
  "point_male_west": {
    "groundX": 0.6649746192893401,
    "groundY": 0.9759450171821306,
    "width": 197,
    "height": 291,
    "crown": {
      "x": 0.6395939086294417,
      "bandY": 0.13,
      "width": 0.49532994923857876
    }
  },
  "point_male_southwest": {
    "groundX": 0.630057803468208,
    "groundY": 0.976271186440678,
    "width": 173,
    "height": 295,
    "crown": {
      "x": 0.5722543352601156,
      "bandY": 0.13,
      "width": 0.5719075144508671
    }
  },
  "point_female_south": {
    "groundX": 0.5416666666666666,
    "groundY": 0.9763513513513513,
    "width": 168,
    "height": 296,
    "crown": {
      "x": 0.5059523809523809,
      "bandY": 0.115,
      "width": 0.590952380952381
    }
  },
  "point_female_southeast": {
    "groundX": 0.4368421052631579,
    "groundY": 0.9761092150170648,
    "width": 190,
    "height": 293,
    "crown": {
      "x": 0.4052631578947368,
      "bandY": 0.115,
      "width": 0.5171578947368421
    }
  },
  "point_female_east": {
    "groundX": 0.4271356783919598,
    "groundY": 0.976027397260274,
    "width": 199,
    "height": 292,
    "crown": {
      "x": 0.3869346733668342,
      "bandY": 0.115,
      "width": 0.4920603015075377
    }
  },
  "point_female_northeast": {
    "groundX": 0.4072164948453608,
    "groundY": 0.9863945578231292,
    "width": 194,
    "height": 294,
    "crown": {
      "x": 0.3917525773195876,
      "bandY": 0.115,
      "width": 0.5082474226804125
    }
  },
  "point_female_north": {
    "groundX": 0.5,
    "groundY": 0.9861111111111112,
    "width": 168,
    "height": 288,
    "crown": {
      "x": 0.48214285714285715,
      "bandY": 0.115,
      "width": 0.5747619047619048
    }
  },
  "point_female_northwest": {
    "groundX": 0.6559139784946236,
    "groundY": 0.986159169550173,
    "width": 186,
    "height": 289,
    "crown": {
      "x": 0.5967741935483871,
      "bandY": 0.115,
      "width": 0.5209677419354839
    }
  },
  "point_female_west": {
    "groundX": 0.6521739130434783,
    "groundY": 0.9759450171821306,
    "width": 207,
    "height": 291,
    "crown": {
      "x": 0.6183574879227053,
      "bandY": 0.115,
      "width": 0.47140096618357497
    }
  },
  "point_female_southwest": {
    "groundX": 0.6134020618556701,
    "groundY": 0.9758620689655172,
    "width": 194,
    "height": 290,
    "crown": {
      "x": 0.5618556701030928,
      "bandY": 0.115,
      "width": 0.5012371134020619
    }
  },
  "like_male_south": {
    "groundX": 0.49333333333333335,
    "groundY": 0.9759450171821306,
    "width": 150,
    "height": 291,
    "crown": {
      "x": 0.4533333333333333,
      "bandY": 0.13,
      "width": 0.6505333333333334
    }
  },
  "like_male_southeast": {
    "groundX": 0.40229885057471265,
    "groundY": 0.9757785467128027,
    "width": 174,
    "height": 289,
    "crown": {
      "x": 0.3620689655172414,
      "bandY": 0.13,
      "width": 0.556896551724138
    }
  },
  "like_male_east": {
    "groundX": 0.3924731182795699,
    "groundY": 0.9758620689655172,
    "width": 186,
    "height": 290,
    "crown": {
      "x": 0.3225806451612903,
      "bandY": 0.13,
      "width": 0.5227956989247312
    }
  },
  "like_male_northeast": {
    "groundX": 0.3806818181818182,
    "groundY": 0.9863481228668942,
    "width": 176,
    "height": 293,
    "crown": {
      "x": 0.36363636363636365,
      "bandY": 0.13,
      "width": 0.5582954545454546
    }
  },
  "like_male_north": {
    "groundX": 0.4899328859060403,
    "groundY": 0.9863013698630136,
    "width": 149,
    "height": 292,
    "crown": {
      "x": 0.46308724832214765,
      "bandY": 0.13,
      "width": 0.6571812080536913
    }
  },
  "like_male_northwest": {
    "groundX": 0.6228571428571429,
    "groundY": 0.9862542955326461,
    "width": 175,
    "height": 291,
    "crown": {
      "x": 0.5542857142857143,
      "bandY": 0.13,
      "width": 0.5576000000000001
    }
  },
  "like_male_west": {
    "groundX": 0.6045197740112994,
    "groundY": 0.9757785467128027,
    "width": 177,
    "height": 289,
    "crown": {
      "x": 0.576271186440678,
      "bandY": 0.13,
      "width": 0.5474576271186441
    }
  },
  "like_male_southwest": {
    "groundX": 0.5802469135802469,
    "groundY": 0.9761092150170648,
    "width": 162,
    "height": 293,
    "crown": {
      "x": 0.5185185185185185,
      "bandY": 0.13,
      "width": 0.6065432098765432
    }
  },
  "like_female_south": {
    "groundX": 0.5240963855421686,
    "groundY": 0.9761904761904762,
    "width": 166,
    "height": 294,
    "crown": {
      "x": 0.4879518072289157,
      "bandY": 0.115,
      "width": 0.5939759036144578
    }
  },
  "like_female_southeast": {
    "groundX": 0.41847826086956524,
    "groundY": 0.976027397260274,
    "width": 184,
    "height": 292,
    "crown": {
      "x": 0.3858695652173913,
      "bandY": 0.115,
      "width": 0.5321739130434783
    }
  },
  "like_female_east": {
    "groundX": 0.40625,
    "groundY": 0.976027397260274,
    "width": 192,
    "height": 292,
    "crown": {
      "x": 0.3645833333333333,
      "bandY": 0.115,
      "width": 0.51
    }
  },
  "like_female_northeast": {
    "groundX": 0.40540540540540543,
    "groundY": 0.9863013698630136,
    "width": 185,
    "height": 292,
    "crown": {
      "x": 0.3891891891891892,
      "bandY": 0.115,
      "width": 0.5292972972972974
    }
  },
  "like_female_north": {
    "groundX": 0.5030674846625767,
    "groundY": 0.9862068965517241,
    "width": 163,
    "height": 290,
    "crown": {
      "x": 0.48466257668711654,
      "bandY": 0.115,
      "width": 0.5965644171779142
    }
  },
  "like_female_northwest": {
    "groundX": 0.6179775280898876,
    "groundY": 0.9862068965517241,
    "width": 178,
    "height": 290,
    "crown": {
      "x": 0.5561797752808989,
      "bandY": 0.115,
      "width": 0.5462921348314608
    }
  },
  "like_female_west": {
    "groundX": 0.5879120879120879,
    "groundY": 0.9757785467128027,
    "width": 182,
    "height": 289,
    "crown": {
      "x": 0.5494505494505495,
      "bandY": 0.115,
      "width": 0.5324175824175824
    }
  },
  "like_female_southwest": {
    "groundX": 0.56,
    "groundY": 0.9759450171821306,
    "width": 175,
    "height": 291,
    "crown": {
      "x": 0.5028571428571429,
      "bandY": 0.115,
      "width": 0.5576000000000001
    }
  }
};
